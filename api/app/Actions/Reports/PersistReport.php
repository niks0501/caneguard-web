<?php

namespace App\Actions\Reports;

use App\Actions\Notifications\CreateNewCaseNotifications;
use App\Models\Report;
use App\Models\ReportFarmer;
use App\Models\User;
use App\Security\DistrictAccess;
use Carbon\CarbonImmutable;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;

class PersistReport
{
    public const FARMER_LINK_REJECTED = 'FARMER_LINK_REJECTED';

    public function __construct(
        private readonly CreateNewCaseNotifications $createNewCaseNotifications,
        private readonly LinkReportFarmer $linkReportFarmer,
    ) {}

    /**
     * @param  array<string, mixed>  $data
     */
    public function handle(
        User $reporter,
        array $data,
        UploadedFile $image,
        string $uuid,
        string $path,
        string $referenceCode,
    ): Report {
        return DB::transaction(function () use (
            $reporter,
            $data,
            $image,
            $uuid,
            $path,
            $referenceCode,
        ) {
            $access = app(DistrictAccess::class);
            $access->requireMobileCapability($reporter, 'report:submit');

            $report = Report::query()->create([
                'uuid' => $uuid,
                'reference_code' => $referenceCode,
                'reporter_id' => $reporter->getKey(),
                'district_id' => $access->pilotId(),
                'client_uuid' => $data['client_uuid'],
                'scan_record_client_uuid' => $data['scan_record_client_uuid'] ?? null,
                'field_survey_client_uuid' => $data['field_survey_client_uuid'] ?? null,
                'barangay' => $data['barangay'],
                'farmer_or_farm_owner_name' => $data['farmer_or_farm_owner_name'] ?? null,
                'province' => $data['province'] ?? null,
                'municipality' => $data['municipality'] ?? null,
                'sugarcane_variety' => $data['sugarcane_variety'] ?? null,
                'crop_age' => $data['crop_age'] ?? null,
                'cane_class' => $data['cane_class'] ?? null,
                'plot_area_hectares' => $data['plot_area_hectares'] ?? null,
                'plot_area_measurement' => $data['plot_area_measurement']
                    ?? (($data['plot_area_hectares'] ?? null) === null
                        ? Report::MEASUREMENT_NOT_MEASURED
                        : Report::MEASUREMENT_MEASURED),
                'affected_area_hectares' => $data['affected_area_hectares'] ?? null,
                'affected_area_measurement' => $data['affected_area_measurement']
                    ?? (($data['affected_area_hectares'] ?? null) === null
                        ? Report::MEASUREMENT_NOT_MEASURED
                        : Report::MEASUREMENT_MEASURED),
                'affected_portion_percent' => $data['affected_portion_percent'] ?? null,
                'affected_portion_measurement' => $data['affected_portion_measurement']
                    ?? (($data['affected_portion_percent'] ?? null) === null
                        ? Report::MEASUREMENT_NOT_MEASURED
                        : Report::MEASUREMENT_MEASURED),
                'field_notes' => $data['field_notes'] ?? null,
                'mismatch_reported' => $data['mismatch_reported'] ?? null,
                'reporter_suspected_condition' => $data['reporter_suspected_condition'] ?? null,
                'reporter_observation_text' => $data['reporter_observation_text'] ?? null,
                'image_path' => $path,
                'image_mime_type' => $image->getMimeType() ?: 'application/octet-stream',
                'image_size_bytes' => $image->getSize(),
                'image_source_type' => $data['image_source_type'],
                'source_width' => $data['source_width'] ?? null,
                'source_height' => $data['source_height'] ?? null,
                'predicted_label' => $data['predicted_label'],
                'confidence' => $data['confidence'],
                'checklist_consistency' => $data['checklist_consistency'],
                'reported_severity' => $data['reported_severity'] ?? null,
                'model_version' => $data['model_version'],
                'preprocess_ms' => $data['preprocess_ms'],
                'inference_ms' => $data['inference_ms'],
                'total_ms' => $data['total_ms'],
                'captured_at' => CarbonImmutable::parse(
                    $data['captured_at'],
                )->utc(),
                'final_latitude' => $data['final_latitude'] ?? null,
                'final_longitude' => $data['final_longitude'] ?? null,
                'location_source' => $data['location_source'] ?? null,
                'location_unavailable_reason' => ($data['location_source'] ?? null) === Report::LOCATION_SOURCE_UNAVAILABLE
                    ? ($data['location_unavailable_reason'] ?? null)
                    : null,
                'gps_accuracy' => $data['gps_accuracy'] ?? null,
                'observed_at' => isset($data['observed_at'])
                    ? CarbonImmutable::parse($data['observed_at'])->utc()
                    : null,
                'submitted_at' => now()->utc(),
                'review_status' => Report::STATUS_SUBMITTED_UNVERIFIED,
                'case_state' => Report::CASE_STATE_OPEN,
                'verification_outcome' => Report::VERIFICATION_OUTCOME_NOT_DETERMINED,
                'field_validation_state' => Report::FIELD_VALIDATION_STATE_UNASSIGNED,
                'referral_state' => Report::REFERRAL_STATE_NOT_REFERRED,
            ]);

            $report->classScores()->createMany(
                collect($data['class_scores'])
                    ->map(fn (float|int|string $score, string $label) => [
                        'label' => $label,
                        'score' => $score,
                    ])
                    ->values()
                    ->all(),
            );
            $report->symptoms()->createMany(
                collect($data['symptom_keys'])
                    ->map(fn (string $key) => ['symptom_key' => $key])
                    ->all(),
            );
            $report->qualityWarnings()->createMany(
                collect($data['quality_warnings'])
                    ->map(fn (string $key) => ['warning_key' => $key])
                    ->all(),
            );

            $this->linkInspectorConfirmedFarmer($reporter, $report, $data['farmer_user_uuid'] ?? null);

            $this->createNewCaseNotifications->handle($report);

            return $report;
        }, attempts: 3);
    }

    /**
     * The inspector picked a registered farmer in person. The server still checks that
     * the account is an active, verified farmer, but a bad pick never fails the upload:
     * the report is kept, no link is made and the outcome is stored on the report as the
     * upload receipt, so a replay of a lost response returns the same outcome.
     */
    private function linkInspectorConfirmedFarmer(User $reporter, Report $report, mixed $farmerUuid): void
    {
        if (! is_string($farmerUuid) || $farmerUuid === '') {
            $this->recordReceipt($report, Report::FARMER_LINK_NOT_REQUESTED);

            return;
        }

        $farmer = User::query()->where('uuid', strtolower($farmerUuid))->first();

        try {
            if ($farmer === null) {
                throw new FarmerLinkRefused('That farmer account was not found.', FarmerLinkRefused::NOT_A_FARMER);
            }

            $this->linkReportFarmer->handle($reporter, $report, $farmer, ReportFarmer::METHOD_INSPECTOR_CONFIRMED);
            $this->recordReceipt($report, Report::FARMER_LINK_LINKED);
        } catch (FarmerLinkRefused $refused) {
            $this->recordReceipt(
                $report,
                Report::FARMER_LINK_REJECTED,
                $refused->reasonCode,
                'The report was saved, but the Farmer account could not be linked: '.$refused->getMessage()
                    .' The office can link a Farmer account later.',
            );
        }
    }

    private function recordReceipt(Report $report, string $outcome, ?string $reasonCode = null, ?string $message = null): void
    {
        $report->forceFill([
            'farmer_link_outcome' => $outcome,
            'farmer_link_reason_code' => $reasonCode,
            'farmer_link_message' => $message,
        ])->save();
    }
}
