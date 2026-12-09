<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Auth\RecordSecurityAudit;
use App\Http\Controllers\Controller;
use App\Models\Advisory;
use App\Models\FarmerInquiry;
use App\Models\FarmerInquiryReply;
use App\Models\SecurityAudit;
use App\Notifications\FarmerInquiryReplyNotification;
use App\Security\FarmerCaseAccess;
use App\Support\FarmerAccess;
use App\Support\FarmerInquiryPresenter;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * The office queue for farmer requests. It is separate from the report queue:
 * a request is early-look advice, never a surveillance record.
 */
class FarmerInquiryController extends Controller
{
    private const STATUSES = [FarmerInquiry::STATUS_NEW, FarmerInquiry::STATUS_REVIEWING, FarmerInquiry::STATUS_REPLIED];

    private const EXPORT_HEADERS = ['submitted_at', 'farmer_name', 'barangay', 'landmark', 'concern', 'status', 'notes', 'replied_at', 'reply_summary'];

    /** Same wording the page shows, so the spreadsheet reads like the queue. */
    private const CONCERN_LABELS = [
        'spreading' => 'Spreading to other leaves',
        'changed_since_last' => 'Changed since last check',
        'new_leaves' => 'New leaves affected',
        'want_to_be_sure' => 'Wants to be sure',
    ];

    private const WITH = ['farmer', 'photos', 'replies.author', 'reviewer', 'followups'];

    public function index(Request $request): JsonResponse
    {
        Gate::authorize('viewAny', FarmerInquiry::class);
        $input = $request->validate([
            ...$this->filterRules(),
            'page' => ['sometimes', 'integer', 'min:1', 'max:100000'],
        ]);
        // Search and barangay narrow both the rows and the per-status counts; status narrows the rows only.
        $scoped = $this->scoped($input);
        $counts = (clone $scoped)->selectRaw('status, count(*) as total')->groupBy('status')->pluck('total', 'status');
        $query = (clone $scoped)->with(['farmer', 'photos', 'replies.author', 'reviewer'])->withFollowupState();
        if (! empty($input['status'])) {
            $query->where('status', $input['status']);
        }
        $this->applySort($query, $input['sort'] ?? 'waiting');
        $page = $query->paginate(25, page: $input['page'] ?? 1);

        return response()->json([
            'data' => $page->getCollection()->map(fn (FarmerInquiry $inquiry) => FarmerInquiryPresenter::office($inquiry, true))->all(),
            'meta' => ['page' => $page->currentPage(), 'per_page' => $page->perPage(), 'total' => $page->total(),
                'waiting' => FarmerInquiry::query()->where('status', '!=', FarmerInquiry::STATUS_REPLIED)->count(),
                'counts' => collect(self::STATUSES)->mapWithKeys(fn (string $status) => [$status => (int) ($counts[$status] ?? 0)])->all()],
        ]);
    }

    /** Streams every request that matches the same filters and sort as the queue, not one page. */
    public function export(Request $request, RecordSecurityAudit $audits): StreamedResponse
    {
        Gate::authorize('viewAny', FarmerInquiry::class);
        $input = $request->validate($this->filterRules());
        $query = $this->scoped($input)->with(['farmer', 'replies']);
        if (! empty($input['status'])) {
            $query->where('status', $input['status']);
        }
        $this->applySort($query, $input['sort'] ?? 'waiting');
        // The search text can be a farmer's name, so the audit keeps only that one was used.
        $audits->handle(SecurityAudit::ACTION_FARMER_REQUESTS_EXPORT, SecurityAudit::OUTCOME_SUCCESS, actor: $request->user(), metadata: [
            'status' => $input['status'] ?? null,
            'barangay' => $input['barangay'] ?? null,
            'searched' => trim((string) ($input['search'] ?? '')) !== '',
            'sort' => $input['sort'] ?? 'waiting',
            'rows' => (clone $query)->reorder()->count(),
        ]);

        return response()->streamDownload(function () use ($query): void {
            $output = fopen('php://output', 'wb');
            if ($output === false) {
                return;
            }
            fputcsv($output, self::EXPORT_HEADERS);
            foreach ($query->lazy(500) as $inquiry) {
                fputcsv($output, array_map($this->neutralizeSpreadsheetFormula(...), [
                    $this->manilaTime($inquiry->created_at),
                    $inquiry->farmer?->name ?? '',
                    $inquiry->barangay,
                    $inquiry->landmark ?? '',
                    self::CONCERN_LABELS[$inquiry->concern] ?? $inquiry->concern ?? '',
                    $inquiry->status,
                    $inquiry->note ?? '',
                    $this->manilaTime($inquiry->replied_at),
                    $this->replySummary($inquiry),
                ]));
            }
            fclose($output);
        }, 'caneguard-farmer-requests-'.now('Asia/Manila')->format('Y-m-d').'.csv', [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Cache-Control' => 'no-store, private',
        ]);
    }

    /** What the farmer was told: the advisory title, then the officer's own note, never the long advisory text. */
    private function replySummary(FarmerInquiry $inquiry): string
    {
        $reply = $inquiry->replies->last();
        if ($reply === null) {
            return '';
        }
        $summary = collect([$reply->advisory_title, $reply->officer_note])
            ->map(fn ($part) => trim((string) $part))
            ->filter()
            ->implode(' - ');

        return $summary !== '' ? $summary : trim((string) $reply->body);
    }

    public function show(string $inquiry): JsonResponse
    {
        $record = FarmerInquiry::query()->with(self::WITH)->where('uuid', $inquiry)->firstOrFail();
        Gate::authorize('view', $record);

        return response()->json(['data' => FarmerInquiryPresenter::office($record)]);
    }

    /** Marks the request as being looked at, so two reviewers do not answer it twice. */
    public function startReview(Request $request, string $inquiry): JsonResponse
    {
        $input = $request->validate(['expected_lock_version' => ['required', 'integer', 'min:1']]);

        return $this->locked($request, $inquiry, $input['expected_lock_version'], function (FarmerInquiry $locked) use ($request) {
            if ($locked->status === FarmerInquiry::STATUS_NEW) {
                $locked->forceFill(['status' => FarmerInquiry::STATUS_REVIEWING, 'reviewed_by_id' => $request->user()->id, 'reviewed_at' => now()]);
                $locked->lock_version++;
                $locked->save();
            }
        });
    }

    /** Answers with a validated advisory, a plain note, or both. The request is then closed. */
    public function reply(Request $request, string $inquiry): JsonResponse
    {
        $input = $request->validate([
            'expected_lock_version' => ['required', 'integer', 'min:1'],
            'advisory_uuid' => ['nullable', 'uuid'],
            'body' => ['nullable', 'string', 'max:1000'],
        ]);
        $body = trim((string) ($input['body'] ?? ''));
        abort_if($body === '' && empty($input['advisory_uuid']), 422, 'Choose an advisory or write a note.');

        if (! empty($input['advisory_uuid'])) {
            $this->assertAdvisoryCanBeSent($input['advisory_uuid'], false);
        }

        return $this->locked($request, $inquiry, $input['expected_lock_version'], function (FarmerInquiry $locked) use ($request, $input, $body) {
            abort_if($locked->status === FarmerInquiry::STATUS_REPLIED, 409, 'This request already has a reply.');
            abort_if($locked->followups()->whereNull('answered_at')->whereNull('withdrawn_at')->exists(), 409, 'Withdraw the active ask before sending a final reply.');
            // Locked so the advisory cannot be archived or hard-deleted between the check and the reply.
            $advisory = empty($input['advisory_uuid']) ? null : $this->assertAdvisoryCanBeSent($input['advisory_uuid'], true);
            FarmerInquiryReply::query()->create([
                'farmer_inquiry_id' => $locked->id,
                'author_id' => $request->user()->id,
                'kind' => $advisory !== null ? FarmerInquiryReply::KIND_ADVICE : FarmerInquiryReply::KIND_NOTE,
                'advisory_id' => $advisory?->id,
                'advisory_title' => $advisory?->title,
                // Both are kept: the advisory wording is frozen, the note is the officer's own.
                'advisory_content_snapshot' => $advisory?->content,
                'officer_note' => $body !== '' ? $body : null,
                // Combined text for older mobile builds that only render `body`.
                'body' => collect([$advisory?->content, $body])
                    ->map(fn ($part) => trim((string) $part))
                    ->filter()
                    ->implode("\n\n"),
            ]);
            $locked->forceFill([
                'status' => FarmerInquiry::STATUS_REPLIED,
                'reviewed_by_id' => $locked->reviewed_by_id ?? $request->user()->id,
                'reviewed_at' => $locked->reviewed_at ?? now(),
                'replied_at' => now(),
            ]);
            $locked->lock_version++;
            $locked->save();
            $farmer = $locked->farmer;
            if (FarmerAccess::notificationsEnabled() && FarmerCaseAccess::isEligibleFarmer($farmer)) {
                $farmer->notify(new FarmerInquiryReplyNotification($farmer, $locked->uuid));
            }
        });
    }

    public function photo(string $inquiry, int $position): StreamedResponse
    {
        $record = FarmerInquiry::query()->where('uuid', $inquiry)->firstOrFail();
        Gate::authorize('view', $record);
        $photo = $record->photos()->where('position', $position)->firstOrFail();
        abort_unless(Storage::disk('local')->exists($photo->path), 404);

        return Storage::disk('local')->response($photo->path, null, [
            'Content-Type' => $photo->mime_type,
            'Cache-Control' => 'private, max-age=300',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    /** @return array<string, mixed> */
    private function filterRules(): array
    {
        return [
            'status' => ['sometimes', 'nullable', 'string', Rule::in(self::STATUSES)],
            'barangay' => ['sometimes', 'nullable', 'string', Rule::in(LocationReferenceController::barangayScope())],
            'search' => ['sometimes', 'nullable', 'string', 'max:160'],
            'sort' => ['sometimes', 'nullable', 'string', Rule::in(['waiting', '-created_at'])],
        ];
    }

    /** Barangay and search filters, shared by the queue, its counts and the export. */
    private function scoped(array $input): Builder
    {
        $scoped = FarmerInquiry::query();
        if (! empty($input['barangay'])) {
            $scoped->where('barangay', $input['barangay']);
        }
        $search = trim((string) ($input['search'] ?? ''));
        if ($search !== '') {
            $term = '%'.str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $search).'%';
            $scoped->where(fn ($q) => $q->where('landmark', 'like', $term)
                ->orWhereHas('farmer', fn ($farmer) => $farmer->where('name', 'like', $term)));
        }

        return $scoped;
    }

    private function applySort(Builder $query, string $sort): void
    {
        if ($sort === '-created_at') {
            $query->orderBy('created_at', 'desc')->orderBy('id', 'desc');

            return;
        }
        // Waiting requests first, oldest first, so none is buried.
        $query->orderByRaw("case when status = 'replied' then 1 else 0 end")
            ->orderByRaw("case when status = 'replied' then -id else id end");
    }

    private function manilaTime(?\DateTimeInterface $time): string
    {
        return $time === null ? '' : CarbonImmutable::instance($time)->timezone('Asia/Manila')->format('Y-m-d h:i A');
    }

    private function neutralizeSpreadsheetFormula(mixed $value): mixed
    {
        if (! is_string($value) || $value === '') {
            return $value;
        }

        return in_array($value[0], ['=', '+', '-', '@', "\t", "\r", "\n"], true) ? "'".$value : $value;
    }

    /** Only reviewed guidance reaches a farmer: never a draft, a retired or an archived one. */
    private function assertAdvisoryCanBeSent(string $uuid, bool $lock): Advisory
    {
        $advisory = Advisory::query()->withTrashed()->where('uuid', $uuid)->when($lock, fn ($query) => $query->lockForUpdate())->first();
        if ($advisory?->isRemovedFromLibrary()) {
            throw ValidationException::withMessages(['advisory_uuid' => Advisory::REMOVED_FROM_LIBRARY_MESSAGE]);
        }
        abort_if($advisory === null || $advisory->status !== Advisory::STATUS_VALIDATED, 422, 'Only a validated advisory can be sent to a farmer.');

        return $advisory;
    }

    /** One locked, version-checked write, so a stale or concurrent change answers 409. */
    private function locked(Request $request, string $uuid, int $expectedVersion, \Closure $change): JsonResponse
    {
        $record = DB::transaction(function () use ($request, $uuid, $expectedVersion, $change): FarmerInquiry {
            $locked = FarmerInquiry::query()->where('uuid', $uuid)->lockForUpdate()->firstOrFail();
            Gate::forUser($request->user())->authorize('respond', $locked);
            abort_if($locked->lock_version !== $expectedVersion, 409, 'This request changed. Reload it and try again.');
            $change($locked);

            return $locked;
        });

        return response()->json(['data' => FarmerInquiryPresenter::office($record->load(self::WITH))]);
    }
}
