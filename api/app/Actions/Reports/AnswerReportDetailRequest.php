<?php

namespace App\Actions\Reports;

use App\Actions\Notifications\CreateLifecycleNotifications;
use App\Models\Report;
use App\Models\ReportAudit;
use App\Models\ReportDetailRequest;
use App\Models\User;
use App\Security\DistrictAccess;
use App\Security\MobileCapabilityRevoked;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class AnswerReportDetailRequest
{
    public function __construct(
        private readonly CreateLifecycleNotifications $notifications,
    ) {}

    /**
     * @param  array{client_uuid: string, answers: array<string, array<string, mixed>>}  $data
     */
    public function handle(User $reporter, Report $report, string $requestUuid, array $data): ReportDetailRequest
    {
        $clientUuid = strtolower($data['client_uuid']);

        return DB::transaction(function () use ($reporter, $report, $requestUuid, $data, $clientUuid): ReportDetailRequest {
            $locked = Report::query()->lockForUpdate()->findOrFail($report->getKey());

            $access = app(DistrictAccess::class);
            $access->requireMobileCapability($reporter, 'report:submit');
            if (! $access->allows($reporter->fresh(), $locked->district_id)) {
                throw new MobileCapabilityRevoked;
            }

            $request = $locked->detailRequests()->where('uuid', $requestUuid)->firstOrFail();
            $request->setRelation('report', $locked);

            if ($request->status === ReportDetailRequest::STATUS_ANSWERED
                && $request->response_client_uuid === $clientUuid
            ) {
                return $request;
            }
            if (! $request->isOpen()) {
                throw new DetailRequestRefused(
                    'This request is no longer open.',
                    DetailRequestRefused::REQUEST_CLOSED,
                    409,
                    [
                        'status' => $request->status,
                        'active_request' => ReportDetailRequest::activeSummary($locked->detailRequests()->get()),
                    ],
                );
            }

            $this->assertAnswersMatch($request, $data['answers']);

            $now = now()->utc();
            $ignored = [];
            $update = [];
            $outcomes = [];
            foreach ($request->fields as $field) {
                $answer = $data['answers'][$field];
                $corrected = $locked->audits()
                    ->where('field', $field)
                    ->where('created_at', '>=', $request->requested_at)
                    ->exists();
                if ($corrected) {
                    $ignored[] = $field;
                    $outcomes[$field] = [
                        'status' => ReportDetailRequest::OUTCOME_IGNORED,
                        'value' => $locked->getAttribute($field),
                        'reason' => ReportDetailRequest::REASON_OFFICE_CORRECTED,
                    ];

                    continue;
                }
                // "Planter doesn't know" counts as an answer but leaves the column empty.
                if (! array_key_exists('value', $answer)) {
                    $outcomes[$field] = ['status' => ReportDetailRequest::OUTCOME_ACCEPTED, 'value' => null];

                    continue;
                }

                ReportAudit::query()->create([
                    'report_id' => $locked->getKey(),
                    'actor_id' => $reporter->getKey(),
                    'field' => $field,
                    'original_value' => $locked->getAttribute($field),
                    'corrected_value' => $answer['value'],
                    'reason' => ReportDetailRequest::ANSWER_REASON,
                    'created_at' => $now,
                ]);
                $update[$field] = $answer['value'];
                $outcomes[$field] = ['status' => ReportDetailRequest::OUTCOME_ACCEPTED, 'value' => $answer['value']];
            }

            $locked->update([...$update, 'lock_version' => $locked->lock_version + 1]);

            $request->update([
                'status' => ReportDetailRequest::STATUS_ANSWERED,
                'answers' => collect($request->fields)
                    ->mapWithKeys(fn (string $field): array => [$field => $data['answers'][$field]])
                    ->all(),
                'ignored_fields' => $ignored,
                'answer_outcomes' => $outcomes,
                'response_client_uuid' => $clientUuid,
                'answered_by_id' => $reporter->getKey(),
                'answered_at' => $now,
            ]);

            $this->notifications->detailsReceived($request);

            return $request;
        }, attempts: 3);
    }

    /**
     * Every requested field must be answered and nothing else may be.
     *
     * @param  array<string, array<string, mixed>>  $answers
     */
    private function assertAnswersMatch(ReportDetailRequest $request, array $answers): void
    {
        $errors = [];
        foreach ($request->fields as $field) {
            if (! isset($answers[$field])) {
                $errors["answers.{$field}"] = ['This requested detail needs an answer.'];
            }
        }
        foreach (array_diff(array_keys($answers), $request->fields) as $field) {
            $errors["answers.{$field}"] = ['This detail was not requested.'];
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }
    }
}
