<?php

namespace App\Actions\Reports;

use App\Actions\Notifications\CreateLifecycleNotifications;
use App\Models\Report;
use App\Models\ReportDetailRequest;
use App\Models\User;
use Illuminate\Support\Facades\DB;

class CreateReportDetailRequest
{
    public function __construct(
        private readonly CreateLifecycleNotifications $notifications,
    ) {}

    /**
     * One open request per report: the report row is locked and the existence
     * check runs under that lock, which works the same on SQLite and MySQL.
     *
     * @param  array{fields: array<int, string>, message?: ?string, expected_version: int}  $data
     */
    public function handle(User $actor, Report $report, array $data): ReportDetailRequest
    {
        return DB::transaction(function () use ($actor, $report, $data): ReportDetailRequest {
            $locked = Report::query()->lockForUpdate()->findOrFail($report->getKey());

            // Same 423 as a review save: not stale, another reviewer holds it.
            abort_if($locked->reviewClaimedByAnother($actor), 423, 'This case is being reviewed by another reviewer.');
            abort_unless((int) $locked->lock_version === (int) $data['expected_version'], 409);

            if ($locked->lifecycleSnapshot()['case_state'] !== Report::CASE_STATE_OPEN) {
                throw new DetailRequestRefused('Only open cases can ask for details.', DetailRequestRefused::CASE_CLOSED, 422);
            }

            $locked->loadMissing('reporter');
            if ($locked->reporter?->role !== User::ROLE_FIELD_REPORTER) {
                throw new DetailRequestRefused('This case has no field reporter to ask.', DetailRequestRefused::NO_REPORTER, 422);
            }

            $open = $locked->detailRequests()->where('status', ReportDetailRequest::STATUS_OPEN)->first();
            if ($open !== null) {
                throw new DetailRequestRefused(
                    'This case already has an open details request.',
                    DetailRequestRefused::OPEN_REQUEST_EXISTS,
                    409,
                    ['detail_request_uuid' => $open->uuid],
                );
            }

            $fields = array_values(array_unique($data['fields']));
            $provided = array_values(array_filter(
                $fields,
                fn (string $field): bool => trim((string) $locked->getAttribute($field)) !== '',
            ));
            if ($provided !== []) {
                throw new DetailRequestRefused(
                    'Some requested details already have a value.',
                    DetailRequestRefused::FIELD_ALREADY_PROVIDED,
                    422,
                    ['fields' => $provided],
                );
            }

            $message = isset($data['message']) ? trim((string) $data['message']) : null;
            $request = $locked->detailRequests()->create([
                'requested_by_id' => $actor->getKey(),
                'fields' => $fields,
                'message' => $message === '' ? null : $message,
                'status' => ReportDetailRequest::STATUS_OPEN,
                'requested_at' => now()->utc(),
            ]);

            // The phone's status feed is keyed on updated_at; lock_version stays
            // put so an open review is not interrupted.
            $locked->touch();

            $this->notifications->detailsRequested($request);

            return $request->setRelation('report', $locked);
        }, attempts: 3);
    }
}
