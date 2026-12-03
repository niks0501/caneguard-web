<?php

namespace App\Actions\Reports;

use App\Actions\Auth\RecordSecurityAudit;
use App\Jobs\DeliverDistrictReport;
use App\Models\District;
use App\Models\DistrictGrant;
use App\Models\DistrictRecipientSet;
use App\Models\DistrictReportEvent;
use App\Models\DistrictReportTransmission;
use App\Models\DistrictReportVersion;
use App\Models\Report;
use App\Models\User;
use App\Security\DistrictAccess;
use App\Support\Cane\CaneReferenceSet;
use Carbon\CarbonImmutable;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;

/** Preparation is not approval; send records an intent, never delivers mail. */
final class DistrictReportWorkflow
{
    public function __construct(private readonly DistrictAccess $access, private readonly BuildWeeklyReportContent $documents, private readonly RenderWeeklyReport $renderer) {}

    public function prepare(User $actor, string $week, bool $appendix = false): DistrictReportVersion
    {
        Gate::forUser($actor)->authorize('create', DistrictReportVersion::class);
        abort_if($appendix && ! $this->appendixAllowed($actor), 403);
        $period = $this->documents->period($week);

        return DB::transaction(function () use ($actor, $period, $week, $appendix): DistrictReportVersion {
            $district = District::query()->lockForUpdate()->findOrFail($this->access->pilotId());

            return $this->createSnapshot($district, $period, $week, $appendix, $actor, 'manual', false);
        }, attempts: 3);
    }

    /**
     * System-authored weekly snapshot for automated cron runs.
     * Never overwrites an already-approved version, and leaves existing drafts
     * intact unless $forceRefresh is explicitly requested.
     */
    public function prepareScheduled(District $district, string $week, bool $forceRefresh = false): DistrictReportVersion
    {
        $period = $this->documents->period($week);

        return DB::transaction(function () use ($district, $period, $week, $forceRefresh): DistrictReportVersion {
            $lockedDistrict = District::query()->lockForUpdate()->findOrFail($district->id);

            return $this->createSnapshot($lockedDistrict, $period, $week, false, null, 'scheduled', ! $forceRefresh);
        }, attempts: 3);
    }

    private function createSnapshot(
        District $district,
        array $period,
        string $week,
        bool $appendix,
        ?User $actor,
        string $source,
        bool $keepExistingVersion,
    ): DistrictReportVersion {
        $latest = DistrictReportVersion::query()->where('district_id', $district->id)
            ->where('week_start', $period['start']->toDateString())->orderByDesc('version')->first();

        if ($source === 'scheduled' && $latest !== null && ($keepExistingVersion || $latest->approved_at !== null)) {
            return $latest;
        }

        $refs = $this->sourceRefs($district->id, $period['start']->toDateString(), true);
        $content = $this->documents->handle($district, $week, $appendix);
        $content['evidence_digest'] = $this->hash($refs);
        $hash = $this->hash($content);
        if ($latest !== null && hash_equals($latest->content_hash, $hash)) {
            return $latest;
        }

        $version = DistrictReportVersion::query()->create([
            'district_id' => $district->id,
            'week_start' => $period['start']->toDateString(),
            'version' => 1 + (int) DistrictReportVersion::query()->where('district_id', $district->id)
                ->where('week_start', $period['start']->toDateString())->max('version'),
            'content' => $content,
            'content_hash' => $hash,
            'source_refs' => $refs,
            'prepared_by_id' => $actor?->id,
            'prepared_source' => $source,
            'prepared_name' => $actor?->name ?? 'Automated weekly scheduler',
            'supersedes_version_id' => $latest?->id,
            'version_reason' => $latest === null ? 'initial' : ($this->hash($content['late_evidence']) !== $this->hash($latest->content['late_evidence'] ?? []) ? 'late_evidence' : 'correction'),
        ]);
        $this->event($version, $source === 'scheduled' ? 'scheduled_prepared' : 'prepared', $actor);

        return $version;
    }

    public function approve(User $actor, DistrictReportVersion $version, string $hash): DistrictReportVersion
    {
        Gate::forUser($actor)->authorize('approve', $version);

        return DB::transaction(function () use ($actor, $version, $hash): DistrictReportVersion {
            $locked = $this->lock($version);
            Gate::forUser($actor->fresh())->authorize('approve', $locked);
            $this->assertCurrent($locked, $hash);
            if ($locked->approved_at !== null) {
                abort_unless($this->approvalValid($locked), 409);

                return $locked;
            }
            abort_unless(in_array($locked->content['contract'] ?? null, BuildWeeklyReportContent::CONTRACTS, true), 409);
            abort_if(($locked->content['appendix_enabled'] ?? false) && ! $this->appendixAllowed($actor), 403);
            $locked->fill([
                'approved_by_id' => $actor->id,
                'approved_grant_id' => null,
                'approved_grant_revision' => null,
                'approved_at' => now()->utc(),
                'approved_name' => $actor->name,
                'approved_title' => 'District Mill Officer',
                'renderer_version' => RenderWeeklyReport::VERSION,
            ]);
            $bytes = $this->renderer->pdf($locked);
            $locked->fill(['document_sha256' => hash('sha256', $bytes), 'document_bytes' => base64_encode($bytes)])->save();
            $this->event($locked, 'approved', $actor);
            app(RecordSecurityAudit::class)->handle('report_approved', 'success', $actor, $actor, ['report_uuid' => $locked->uuid]);

            return $locked;
        }, attempts: 3);
    }

    public function requestSend(User $actor, DistrictReportVersion $version, string $hash, string $key): DistrictReportTransmission
    {
        Gate::forUser($actor)->authorize('send', $version);
        // The office delivery contract is a separate launch gate, default closed.
        abort_unless(config('caneguard.weekly_send_enabled') === true, 503);

        return DB::transaction(function () use ($actor, $version, $hash, $key): DistrictReportTransmission {
            $locked = $this->lock($version);
            Gate::forUser($actor->fresh())->authorize('send', $locked);
            $this->assertCurrent($locked, $hash);
            abort_unless($this->approvalValid($locked), 409);
            $existing = DistrictReportTransmission::query()->where('idempotency_key', $key)->first();
            if ($existing !== null) {
                abort_unless($existing->district_report_version_id === $locked->id && $existing->requested_by_id === $actor->id
                    && $existing->state !== 'cancelled', 409);

                return $existing;
            }
            abort_if(DistrictReportTransmission::query()->where('district_report_version_id', $locked->id)
                ->whereIn('state', ['pending', 'delivering', 'sent'])->exists(), 409);
            abort_if(($locked->content['appendix_enabled'] ?? false) && config('caneguard.weekly_appendix_enabled') !== true, 403);
            $recipients = DistrictRecipientSet::query()->where('district_id', $locked->district_id)
                ->whereNull('revoked_at')->orderByDesc('id')->lockForUpdate()->first();
            abort_unless($recipients !== null && $recipients->recipients !== [], 409);
            $intent = DistrictReportTransmission::query()->create([
                'district_report_version_id' => $locked->id,
                'district_recipient_set_id' => $recipients->id,
                'requested_by_id' => $actor->id,
                'requested_name' => $actor->name,
                'send_grant_id' => null,
                'send_grant_revision' => null,
                'idempotency_key' => $key,
                'state' => 'pending',
            ]);
            $this->event($locked, 'send_requested', $actor, null, $intent);
            app(RecordSecurityAudit::class)->handle('report_send_requested', 'success', $actor, $actor, ['report_uuid' => $locked->uuid]);
            DeliverDistrictReport::dispatch($intent->id)->onConnection('database')->afterCommit();

            return $intent;
        }, attempts: 3);
    }

    /** Called by the transport worker immediately before claiming delivery. */
    public function checkPending(DistrictReportTransmission $intent): bool
    {
        // Resolve the district before the transaction: a repeatable-read snapshot must not predate its lock.
        $version = DistrictReportVersion::findOrFail($intent->district_report_version_id);

        return DB::transaction(function () use ($intent, $version): bool {
            $version = $this->lock($version);
            $intent = DistrictReportTransmission::query()->lockForUpdate()->findOrFail($intent->id);
            if ($intent->state !== 'pending') {
                return false;
            }
            $actor = User::findOrFail($intent->requested_by_id);
            $recipients = DistrictRecipientSet::findOrFail($intent->district_recipient_set_id);
            $valid = config('caneguard.weekly_send_enabled') === true && Gate::forUser($actor)->allows('send', $version)
                && $recipients->revoked_at === null && $recipients->district_id === $version->district_id
                && $this->approvalValid($version) && $this->isCurrent($version, $version->content_hash)
                && (! ($version->content['appendix_enabled'] ?? false) || config('caneguard.weekly_appendix_enabled') === true);
            if (! $valid) {
                $intent->update(['state' => 'cancelled']);
                $this->event($version, 'cancelled', $actor, null, $intent);
            }

            return $valid;
        }, attempts: 3);
    }

    private function lock(DistrictReportVersion $version): DistrictReportVersion
    {
        District::query()->whereKey($version->district_id)->lockForUpdate()->firstOrFail();

        return DistrictReportVersion::query()->lockForUpdate()->findOrFail($version->id);
    }

    private function approvalValid(DistrictReportVersion $version): bool
    {
        if ($version->approved_at === null) {
            return false;
        }

        // Sealed historical sign-off is not a second current-user authorization gate.
        // The requesting Admin's Policy and current evidence are checked separately.
        return $version->document_sha256 !== null && $version->document_bytes !== null;
    }

    private function assertCurrent(DistrictReportVersion $version, string $hash): void
    {
        abort_unless($this->isCurrent($version, $hash), 409);
    }

    /** Null when the version is current; otherwise why it is not. Never needs the caller's hash. */
    public function staleReason(DistrictReportVersion $version): ?string
    {
        if (DistrictReportVersion::query()->where('district_id', $version->district_id)
            ->where('week_start', $version->week_start)->where('version', '>', $version->version)->exists()) {
            return 'newer_version';
        }

        return $this->isCurrent($version, $version->content_hash) ? null : 'evidence_changed';
    }

    private function isCurrent(DistrictReportVersion $version, string $hash): bool
    {
        return hash_equals($version->content_hash, $hash)
            && hash_equals($version->content_hash, $this->hash($version->content))
            && ! DistrictReportVersion::query()->where('district_id', $version->district_id)
                ->where('week_start', $version->week_start)->where('version', '>', $version->version)->exists()
            && hash_equals($this->hash($version->source_refs), $this->hash($this->sourceRefs($version->district_id, $version->week_start)));
    }

    private function sourceRefs(int $districtId, string $weekStart, bool $lock = false): array
    {
        $start = CarbonImmutable::parse($weekStart, 'Asia/Manila')->startOfDay();

        $lateIds = $this->documents->lateQuery($districtId, $start)->select('id');
        // A reference-value update changes the yield estimate, so it must
        // invalidate an unapproved draft like an evidence edit does.
        $referenceVersion = CaneReferenceSet::current()->version;

        return Report::query()->where('district_id', $districtId)
            ->where(fn ($query) => $query->where(fn ($q) => $q->where('submitted_at', '>=', $start->utc())->where('submitted_at', '<', $start->addWeek()->utc()))
                ->orWhereIn('id', $lateIds))
            ->orderBy('id')->when($lock, fn ($query) => $query->lockForUpdate())->get()
            ->map(fn (Report $report): array => [
                'uuid' => $report->uuid,
                'version' => (int) $report->lock_version,
                'evidence_hash' => $this->hash(Arr::only($report->getAttributes(), Report::weeklyReportEvidenceAttributes())),
                'reference_version' => $referenceVersion,
            ])->all();
    }

    private function hash(array $content): string
    {
        return hash('sha256', json_encode($this->canonical($content), JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
    }

    private function canonical(array $value): array
    {
        if (! array_is_list($value)) {
            ksort($value);
        }
        foreach ($value as $key => $item) {
            if (is_array($item)) {
                $value[$key] = $this->canonical($item);
            }
        }

        return $value;
    }

    public function appendixAllowed(User $actor): bool
    {
        return config('caneguard.weekly_appendix_enabled') === true
            && $actor->isActiveAdmin();
    }

    public function event(DistrictReportVersion $version, string $action, ?User $actor = null, ?DistrictGrant $grant = null, ?DistrictReportTransmission $intent = null): void
    {
        DistrictReportEvent::query()->create([
            'district_report_version_id' => $version->id,
            'district_id' => $version->district_id,
            'week_start' => $version->week_start,
            'content_hash' => $version->content_hash,
            'action' => $action,
            'actor_id' => $actor?->id,
            'actor_uuid' => $actor?->uuid,
            'actor_role' => $actor?->role ?? 'system',
            'grant_id' => $intent?->send_grant_id ?? $grant?->id,
            'grant_revision' => $intent?->send_grant_revision ?? $grant?->revision,
            'recipient_set_id' => $intent?->district_recipient_set_id,
            'idempotency_key' => $intent?->idempotency_key,
            'created_at' => now()->utc(),
        ]);
    }
}
