<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Advisory;
use App\Models\FarmerAdvisoryBroadcast;
use App\Models\User;
use App\Notifications\FarmerBroadcastNotification;
use App\Services\BroadcastTranslator;
use App\Support\FarmerNotificationCopy;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use RuntimeException;

/**
 * Office side of barangay broadcasts: publish validated guidance to farmers,
 * and withdraw it. Reach is counted from home barangay alone.
 */
class FarmerBroadcastController extends Controller
{
    private function authorizeOffice(Request $request): void
    {
        abort_unless($request->user()?->hasWebAccess(), 403);
    }

    /**
     * @return array{total_verified_farmers: int, unhomed_farmers: int, barangay_counts: array<string, int>}
     */
    private function farmerReachSummary(): array
    {
        $grouped = User::query()
            ->where('role', User::ROLE_FARMER)
            ->where('is_active', true)
            ->whereNotNull('email_verified_at')
            ->selectRaw('barangay, COUNT(*) as farmer_count')
            ->groupBy('barangay')
            ->get();

        $total = 0;
        $unhomed = 0;
        $barangayCounts = [];
        foreach ($grouped as $row) {
            $count = (int) $row->farmer_count;
            $total += $count;
            if (is_string($row->barangay) && $row->barangay !== '') {
                $barangayCounts[$row->barangay] = $count;
            } else {
                // No home barangay: only an all-barangays broadcast can reach them.
                $unhomed += $count;
            }
        }
        ksort($barangayCounts);

        return [
            'total_verified_farmers' => $total,
            'unhomed_farmers' => $unhomed,
            'barangay_counts' => $barangayCounts,
        ];
    }

    /**
     * @param  array{total_verified_farmers: int, unhomed_farmers: int, barangay_counts: array<string, int>}|null  $reachSummary
     * @return array<string, mixed>
     */
    private function present(FarmerAdvisoryBroadcast $broadcast, ?array $reachSummary = null): array
    {
        if ($reachSummary !== null) {
            $reach = $broadcast->barangays === null
                ? $reachSummary['total_verified_farmers']
                : array_sum(array_map(
                    fn (string $barangay): int => $reachSummary['barangay_counts'][$barangay] ?? 0,
                    array_values(array_unique($broadcast->barangays)),
                ));
        } else {
            $farmers = User::query()->where('role', User::ROLE_FARMER)->where('is_active', true)->whereNotNull('email_verified_at');
            if ($broadcast->barangays !== null) {
                $farmers->whereIn('barangay', $broadcast->barangays);
            }
            $reach = $farmers->count();
        }

        return [
            'uuid' => $broadcast->uuid,
            'advisory' => ['uuid' => $broadcast->advisory->uuid, 'code' => $broadcast->advisory->code, 'title' => $broadcast->advisory->title],
            'headline_tl' => $broadcast->headline_tl,
            'headline_en' => $broadcast->headline_en,
            'body_tl' => $broadcast->body_tl,
            'body_en' => $broadcast->body_en,
            'machine_translated' => $broadcast->machine_translated,
            'barangays' => $broadcast->barangays,
            'published_at' => $broadcast->published_at->toISOString(),
            'expires_at' => $broadcast->expires_at->toISOString(),
            'retired_at' => $broadcast->retired_at?->toISOString(),
            'live' => $broadcast->isLive(),
            'reach' => $reach,
        ];
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorizeOffice($request);
        $reachSummary = $this->farmerReachSummary();
        $rows = FarmerAdvisoryBroadcast::query()->with('advisory')->orderByDesc('id')->limit(50)->get();

        return response()->json([
            'data' => $rows->map(fn (FarmerAdvisoryBroadcast $row) => $this->present($row, $reachSummary))->all(),
            'meta' => [
                'total_verified_farmers' => $reachSummary['total_verified_farmers'],
                'unhomed_farmers' => $reachSummary['unhomed_farmers'],
                'barangay_counts' => $reachSummary['barangay_counts'] === []
                    ? new \stdClass
                    : $reachSummary['barangay_counts'],
            ],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorizeOffice($request);
        $input = $request->validate([
            'advisory_uuid' => ['required', 'uuid'],
            'headline_tl' => ['required', 'string', 'max:160', 'not_regex:/^\s*$/'],
            'headline_en' => ['required', 'string', 'max:160', 'not_regex:/^\s*$/'],
            'body_tl' => ['required', 'string', 'max:2000', 'not_regex:/^\s*$/'],
            'body_en' => ['required', 'string', 'max:2000', 'not_regex:/^\s*$/'],
            'all_barangays' => ['sometimes', 'boolean'],
            'barangays' => ['sometimes', 'array', 'max:60'],
            'barangays.*' => ['string', 'distinct', Rule::in(LocationReferenceController::barangayScope())],
            'expires_in_days' => ['sometimes', 'integer', 'between:1,'.FarmerAdvisoryBroadcast::MAX_DAYS],
            'machine_translated' => ['sometimes', 'nullable', 'string', Rule::in(['tl', 'en', 'both'])],
        ]);
        $all = $request->boolean('all_barangays');
        // Reach is always a deliberate choice: every barangay, or a named list.
        abort_if($all === (($input['barangays'] ?? []) !== []), 422, 'Choose all barangays or at least one barangay.');

        $broadcast = DB::transaction(function () use ($request, $input, $all): FarmerAdvisoryBroadcast {
            // Only reviewed guidance is ever broadcast; the lock keeps it from being retired mid-publish.
            $advisory = Advisory::query()->withTrashed()->where('uuid', $input['advisory_uuid'])->lockForUpdate()->first();
            if ($advisory?->isRemovedFromLibrary()) {
                throw ValidationException::withMessages(['advisory_uuid' => Advisory::REMOVED_FROM_LIBRARY_MESSAGE]);
            }
            abort_if($advisory === null || $advisory->status !== Advisory::STATUS_VALIDATED, 422, 'Only a validated advisory can be broadcast.');

            return FarmerAdvisoryBroadcast::query()->create([
                'advisory_id' => $advisory->id,
                'headline_tl' => trim($input['headline_tl']),
                'headline_en' => trim($input['headline_en']),
                'body_tl' => trim($input['body_tl']),
                'body_en' => trim($input['body_en']),
                'machine_translated' => $input['machine_translated'] ?? null,
                'barangays' => $all ? null : array_values($input['barangays']),
                'published_by_id' => $request->user()->id,
                'published_at' => now(),
                'expires_at' => now()->addDays($input['expires_in_days'] ?? FarmerAdvisoryBroadcast::DEFAULT_DAYS),
            ]);
        });

        $this->dispatchBroadcastPushes($broadcast);

        return response()->json(['data' => $this->present($broadcast->load('advisory'))], 201);
    }

    private function dispatchBroadcastPushes(FarmerAdvisoryBroadcast $broadcast): void
    {
        if (! (bool) config('services.expo.enabled')) {
            return;
        }

        $farmers = User::query()
            ->where('role', User::ROLE_FARMER)
            ->where('is_active', true)
            ->whereNotNull('email_verified_at')
            ->when($broadcast->barangays !== null, fn ($q) => $q->whereIn('barangay', $broadcast->barangays))
            ->whereExists(fn ($q) => $q->selectRaw('1')->from('notification_devices')->whereColumn('notification_devices.user_id', 'users.id'))
            ->get();

        foreach ($farmers as $farmer) {
            $copy = FarmerNotificationCopy::push('farmer_broadcast', $farmer, null);
            $farmer->notify(new FarmerBroadcastNotification(
                $farmer->uuid,
                $broadcast->uuid,
                $copy['title'],
                $copy['body'],
            ));
        }
    }

    /** Withdraws a broadcast from farmers' phones. Idempotent. */
    public function retire(Request $request, string $broadcast): JsonResponse
    {
        $this->authorizeOffice($request);
        $row = DB::transaction(function () use ($request, $broadcast): FarmerAdvisoryBroadcast {
            $locked = FarmerAdvisoryBroadcast::query()->where('uuid', $broadcast)->lockForUpdate()->firstOrFail();
            if ($locked->retired_at === null) {
                $locked->forceFill(['retired_at' => now(), 'retired_by_id' => $request->user()->id])->save();
            }

            return $locked;
        });

        return response()->json(['data' => $this->present($row->load('advisory'))]);
    }

    /** Translates a broadcast headline and body between English and Tagalog. */
    public function translate(Request $request, BroadcastTranslator $translator): JsonResponse
    {
        $this->authorizeOffice($request);

        if (! $translator->isEnabled()) {
            return response()->json([
                'code' => 'TRANSLATION_UNAVAILABLE',
                'message' => 'Broadcast translation is not enabled.',
            ], 503);
        }

        $input = $request->validate([
            'source_lang' => ['required', 'string', Rule::in(['en', 'tl'])],
            'target_lang' => ['required', 'string', Rule::in(['en', 'tl']), 'different:source_lang'],
            'headline' => ['required', 'string', 'max:160', 'not_regex:/^\s*$/'],
            'body' => ['required', 'string', 'max:2000', 'not_regex:/^\s*$/'],
        ]);

        try {
            $translated = $translator->translate(
                trim($input['headline']),
                trim($input['body']),
                $input['source_lang'],
                $input['target_lang'],
            );
        } catch (RuntimeException) {
            return response()->json([
                'code' => 'TRANSLATION_UNAVAILABLE',
                'message' => 'Translation service is unavailable. Please type the translation manually.',
            ], 503);
        }

        return response()->json([
            'data' => [
                'headline' => $translated['headline'],
                'body' => $translated['body'],
                'target_lang' => $input['target_lang'],
            ],
        ]);
    }
}
