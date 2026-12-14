<?php

namespace App\Actions\Reports;

use App\Models\Report;
use App\Models\ReportFarmer;
use App\Models\User;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

/**
 * Connect a registered farmer to a case. Always a human decision: nothing here
 * matches names or runs in bulk. Idempotent: an active link is returned as is,
 * and an unlinked one is reactivated on the same row. Linking never replays
 * earlier notifications.
 */
class LinkReportFarmer
{
    public const AUDIT_ACTION = 'farmer_linked';

    public const WARNING_BARANGAY_MISMATCH = 'BARANGAY_MISMATCH';

    public function __construct(private readonly RecordReportReviewEvent $recordReviewEvent) {}

    /**
     * @return array{link: ReportFarmer, changed: bool, warnings: array<int, array{code: string, message: string}>}
     *
     * @throws FarmerLinkRefused
     */
    public function handle(
        User $actor,
        Report $report,
        User $farmer,
        string $method = ReportFarmer::METHOD_OFFICE_LINKED,
    ): array {
        $this->assertEligible($farmer);

        try {
            [$link, $changed] = DB::transaction(fn () => $this->apply($actor, $report, $farmer, $method));
        } catch (UniqueConstraintViolationException) {
            // A concurrent request linked the same pair first: stay idempotent.
            $link = ReportFarmer::query()->where('report_id', $report->getKey())
                ->where('farmer_user_id', $farmer->getKey())->firstOrFail();
            $changed = false;
        }

        return [
            'link' => $link->loadMissing('farmer'),
            'changed' => $changed,
            'warnings' => $this->warnings($report, $farmer),
        ];
    }

    /** @throws FarmerLinkRefused */
    public function assertEligible(User $farmer): void
    {
        if ($farmer->role !== User::ROLE_FARMER) {
            throw new FarmerLinkRefused('Only a farmer account can be connected to a case.', FarmerLinkRefused::NOT_A_FARMER);
        }
        if (! $farmer->is_active) {
            throw new FarmerLinkRefused('This farmer account is disabled.', FarmerLinkRefused::FARMER_DISABLED);
        }
        if (! $farmer->hasVerifiedEmail()) {
            throw new FarmerLinkRefused('This Farmer account has not verified its email yet.', FarmerLinkRefused::FARMER_UNVERIFIED);
        }
    }

    /** A different home barangay is common (land outside it), so it is only a warning. */
    private function warnings(Report $report, User $farmer): array
    {
        $home = trim((string) $farmer->barangay);
        if ($home !== '' && mb_strtolower($home) === mb_strtolower(trim((string) $report->barangay))) {
            return [];
        }

        return [[
            'code' => self::WARNING_BARANGAY_MISMATCH,
            'message' => $home === ''
                ? 'This farmer has not set a home barangay. Check that this is the right person.'
                : "This farmer's home barangay ({$home}) differs from the case barangay ({$report->barangay}). Check that this is the right person.",
        ]];
    }

    /** @return array{0: ReportFarmer, 1: bool} */
    private function apply(User $actor, Report $report, User $farmer, string $method): array
    {
        $existing = ReportFarmer::query()
            ->where('report_id', $report->getKey())
            ->where('farmer_user_id', $farmer->getKey())
            ->lockForUpdate()
            ->first();

        if ($existing?->isActive()) {
            return [$existing, false];
        }

        $now = now()->utc();
        $values = [
            'method' => $method,
            'state' => ReportFarmer::STATE_ACTIVE,
            'linked_by_id' => $actor->getKey(),
            'linked_at' => $now,
            'unlinked_by_id' => null,
            'unlinked_at' => null,
            'unlink_reason' => null,
        ];

        $link = $existing ?? new ReportFarmer(['report_id' => $report->getKey(), 'farmer_user_id' => $farmer->getKey()]);
        $link->fill($values)->save();

        $this->recordReviewEvent->handle($report, [
            'actor_id' => $actor->getKey(),
            'action_taken' => self::AUDIT_ACTION,
            // A mismatch never blocks a link; it is kept in the audit so the office can see it later.
            'notes' => trim(($existing === null
                ? "Linked farmer {$farmer->name}."
                : "Re-linked farmer {$farmer->name}.")
                .' '.collect($this->warnings($report, $farmer))->pluck('message')->map(fn (string $m) => "Warning: {$m}")->implode(' ')),
            'created_at' => $now,
        ]);

        return [$link, true];
    }
}
