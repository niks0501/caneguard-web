<?php

use App\Http\Controllers\Api\HealthController;
use App\Http\Controllers\Api\V1\AdminUserRoleController;
use App\Http\Controllers\Api\V1\AdvisoryController;
use App\Http\Controllers\Api\V1\AerialAnalysisSettingsController;
use App\Http\Controllers\Api\V1\AuthenticatedUserController;
use App\Http\Controllers\Api\V1\DashboardSummaryController;
use App\Http\Controllers\Api\V1\DashboardTargetsController;
use App\Http\Controllers\Api\V1\DistrictAccessController;
use App\Http\Controllers\Api\V1\DistrictReportController;
use App\Http\Controllers\Api\V1\DistrictReportingSettingsController;
use App\Http\Controllers\Api\V1\DistrictRssiReportController;
use App\Http\Controllers\Api\V1\FarmerBroadcastController;
use App\Http\Controllers\Api\V1\FarmerInquiryController;
use App\Http\Controllers\Api\V1\FarmerInquiryFollowupController;
use App\Http\Controllers\Api\V1\FieldReporterController;
use App\Http\Controllers\Api\V1\FieldSurveyMapController;
use App\Http\Controllers\Api\V1\FieldValidationPhotoController;
use App\Http\Controllers\Api\V1\FieldValidationQueueController;
use App\Http\Controllers\Api\V1\FollowUpReminderSettingsController;
use App\Http\Controllers\Api\V1\LinkDuplicateReportController;
use App\Http\Controllers\Api\V1\LocationReferenceController;
use App\Http\Controllers\Api\V1\MapReportController;
use App\Http\Controllers\Api\V1\MobileAssignmentAerialAnalysisController;
use App\Http\Controllers\Api\V1\MobileAssignmentAerialMediaController;
use App\Http\Controllers\Api\V1\MobileAssignmentFieldMapController;
use App\Http\Controllers\Api\V1\MobileAuthController;
use App\Http\Controllers\Api\V1\MobileCaneReferenceController;
use App\Http\Controllers\Api\V1\MobileDeviceController;
use App\Http\Controllers\Api\V1\MobileFarmerAdvisoryController;
use App\Http\Controllers\Api\V1\MobileFarmerInquiryController;
use App\Http\Controllers\Api\V1\MobileFarmerLookupController;
use App\Http\Controllers\Api\V1\MobileFieldSurveyController;
use App\Http\Controllers\Api\V1\MobileFieldSurveyOfficeStatusController;
use App\Http\Controllers\Api\V1\MobileFieldValidationAssignmentController;
use App\Http\Controllers\Api\V1\MobileFieldValidationCompletionController;
use App\Http\Controllers\Api\V1\MobileMapTileController;
use App\Http\Controllers\Api\V1\MobileNotificationController;
use App\Http\Controllers\Api\V1\MobilePossibleRecentMatchesController;
use App\Http\Controllers\Api\V1\MobilePreviousEvidencePhotoController;
use App\Http\Controllers\Api\V1\MobileReportController;
use App\Http\Controllers\Api\V1\MobileReportDetailRequestResponseController;
use App\Http\Controllers\Api\V1\MobileReportPhotoController;
use App\Http\Controllers\Api\V1\MobileReportStatusController;
use App\Http\Controllers\Api\V1\MonthlyReportSummaryController;
use App\Http\Controllers\Api\V1\NotificationController;
use App\Http\Controllers\Api\V1\NotificationPreferencesController;
use App\Http\Controllers\Api\V1\OpenReportController;
use App\Http\Controllers\Api\V1\ReferralSummaryController;
use App\Http\Controllers\Api\V1\ReportAerialAnalysisController;
use App\Http\Controllers\Api\V1\ReportAnalyticsController;
use App\Http\Controllers\Api\V1\ReportController;
use App\Http\Controllers\Api\V1\ReportDetailRequestController;
use App\Http\Controllers\Api\V1\ReportDocumentController;
use App\Http\Controllers\Api\V1\ReportDuplicateDismissalController;
use App\Http\Controllers\Api\V1\ReportExportController;
use App\Http\Controllers\Api\V1\ReportFarmerController;
use App\Http\Controllers\Api\V1\ReportHarvestOutcomeController;
use App\Http\Controllers\Api\V1\ReportImageController;
use App\Http\Controllers\Api\V1\ReportPossibleMatchesController;
use App\Http\Controllers\Api\V1\ReportReviewClaimController;
use App\Http\Controllers\Api\V1\ReviewReportController;
use App\Http\Controllers\Api\V1\UpdateReportAffectedFieldsController;
use App\Http\Controllers\Api\V1\ValidationRoundController;
use App\Http\Controllers\Api\V1\WebAccountsController;
use App\Http\Controllers\Api\V1\WeeklyRssiExportController;
use App\Http\Controllers\Api\V1\YieldReferenceSettingsController;
use App\Http\Controllers\Api\V2\AccountsController;
use App\Http\Controllers\Api\V2\MobileReportController as MobileV2ReportController;
use App\Http\Controllers\Api\V3\MobileReportController as MobileV3ReportController;
use App\Http\Controllers\Auth\ChangeEmailController;
use App\Http\Controllers\Auth\ChangePasswordController;
use App\Http\Controllers\Auth\DisableBiometricController;
use App\Http\Middleware\DeprecatedAccountApi;
use App\Http\Middleware\EnsureAccountsAccess;
use Illuminate\Support\Facades\Route;

Route::get('/health', HealthController::class);

Route::prefix('v1/admin/accounts')->middleware([
    'auth:sanctum', 'access.identity', 'verified', EnsureAccountsAccess::class,
])->group(function () {
    Route::get('/', [WebAccountsController::class, 'index']);
    Route::post('/', [WebAccountsController::class, 'store'])->middleware('throttle:10,1');
    Route::get('/field', [WebAccountsController::class, 'fieldIndex']);
    Route::get('/farmers', [WebAccountsController::class, 'farmerIndex']);
    Route::patch('/farmers/{uuid}', [WebAccountsController::class, 'updateFarmer'])->whereUuid('uuid')->middleware('throttle:10,1');
    Route::get('/{uuid}', [WebAccountsController::class, 'show'])->whereUuid('uuid');
    Route::get('/{uuid}/events', [WebAccountsController::class, 'events'])->whereUuid('uuid');
    Route::post('/{uuid}/invite', [WebAccountsController::class, 'resendInvite'])->whereUuid('uuid')->middleware('throttle:5,1');
    Route::post('/{uuid}/revoke-mobile', [WebAccountsController::class, 'revokeMobile'])->whereUuid('uuid')->middleware('throttle:10,1');
    Route::patch('/{uuid}', [WebAccountsController::class, 'update'])->whereUuid('uuid')->middleware('throttle:10,1');
    Route::put('/{uuid}/access', [WebAccountsController::class, 'access'])->whereUuid('uuid')->middleware('throttle:10,1');
});

// Compatibility writers remain functional for this release, with caller telemetry.
Route::prefix('v2/admin/accounts')->middleware([
    'auth:sanctum', 'access.identity', 'verified', EnsureAccountsAccess::class, DeprecatedAccountApi::class,
])->group(function () {
    Route::get('/', [AccountsController::class, 'index']);
    Route::post('/approval-transfer', [AccountsController::class, 'transfer'])->middleware('throttle:10,1');
    Route::get('/{uuid}', [AccountsController::class, 'show'])->whereUuid('uuid');
    Route::get('/{uuid}/events', [AccountsController::class, 'events'])->whereUuid('uuid');
    Route::put('/{uuid}/review', [AccountsController::class, 'review'])->whereUuid('uuid')->middleware('throttle:10,1');
    Route::put('/{uuid}/access', [DistrictAccessController::class, 'accounts'])->whereUuid('uuid')->middleware('throttle:10,1');
});

Route::post('/v1/mobile/auth/login', [MobileAuthController::class, 'login'])
    ->middleware('throttle:login');
Route::get('/v1/mobile/auth/me', [MobileAuthController::class, 'me'])
    ->middleware(['auth:sanctum', 'access.identity', 'mobile.token'])
    ->name('api.v1.mobile.auth.me');
Route::get('/v1/reference/locations', LocationReferenceController::class)
    ->middleware(['auth:sanctum', 'verified', 'access.identity', 'mobile.token']);

Route::prefix('v1')->middleware(['auth:sanctum', 'access.identity', 'verified'])->group(function () {
    Route::get('/me', AuthenticatedUserController::class)->middleware('office.access');
    Route::post('/auth/password', ChangePasswordController::class)
        ->name('api.v1.auth.password');
    Route::patch('/auth/email', ChangeEmailController::class)
        ->name('api.v1.auth.email');
    Route::post('/auth/biometric/disable', DisableBiometricController::class)
        ->name('api.v1.auth.biometric.disable');
    Route::middleware('office.access')->group(function () {
        Route::get('/auth/devices', [MobileAuthController::class, 'devices'])->name('api.v1.auth.devices');
        Route::delete('/auth/devices/{device}', [MobileAuthController::class, 'revokeDevice'])->whereNumber('device')->name('api.v1.auth.devices.revoke');
        Route::put('/admin/users/{user:uuid}/access', DistrictAccessController::class)
            ->middleware([EnsureAccountsAccess::class, DeprecatedAccountApi::class]);
        Route::patch('/admin/users/{user:uuid}/role', AdminUserRoleController::class)
            ->middleware([EnsureAccountsAccess::class, DeprecatedAccountApi::class])->name('api.v1.admin.users.role');
        Route::get('/district-reports', [DistrictReportController::class, 'index']);
        Route::post('/district-reports', [DistrictReportController::class, 'prepare']);
        Route::get('/district-reports/weekly-bundle', [DistrictReportController::class, 'bundle'])
            ->name('api.v1.district-reports.weekly-bundle');
        Route::get('/district-reports/{version}/document', [DistrictReportController::class, 'document'])
            ->name('api.v1.reports.documents.district-version');
        Route::get('/district-reports/{version}/pdf', [DistrictReportController::class, 'pdf']);
        Route::get('/district-rssi-reports', [DistrictRssiReportController::class, 'index']);
        Route::post('/district-rssi-reports', [DistrictRssiReportController::class, 'prepare']);
        Route::get('/district-rssi-reports/{version}/document', [DistrictRssiReportController::class, 'document'])
            ->name('api.v1.reports.documents.rssi-version');
        Route::get('/district-rssi-reports/{version}/pdf', [DistrictRssiReportController::class, 'pdf']);
        Route::get('/district-rssi-reports/{version}/csv', [DistrictRssiReportController::class, 'csv']);
        Route::get('/district-reporting-settings', [DistrictReportingSettingsController::class, 'show'])->middleware(EnsureAccountsAccess::class);
        Route::put('/district-reporting-settings', [DistrictReportingSettingsController::class, 'update'])->middleware(EnsureAccountsAccess::class);
        Route::get('/settings/follow-up-reminders', [FollowUpReminderSettingsController::class, 'show'])->middleware(EnsureAccountsAccess::class);
        Route::put('/settings/follow-up-reminders', [FollowUpReminderSettingsController::class, 'update'])->middleware([EnsureAccountsAccess::class, 'throttle:10,1']);
        Route::get('/settings/yield-reference', [YieldReferenceSettingsController::class, 'show'])->middleware(EnsureAccountsAccess::class);
        Route::post('/settings/yield-reference', [YieldReferenceSettingsController::class, 'store'])->middleware([EnsureAccountsAccess::class, 'throttle:10,1']);
        Route::get('/admin/aerial-analysis', [AerialAnalysisSettingsController::class, 'show'])->middleware(EnsureAccountsAccess::class);
        Route::put('/admin/aerial-analysis', [AerialAnalysisSettingsController::class, 'update'])->middleware(EnsureAccountsAccess::class);
        Route::match(['get', 'post'], '/district-recipient-sets/{operation?}', fn () => response()->json([
            'message' => 'The in-system report email workflow was retired. Download the weekly package to send via Gmail.',
        ], 410)->header('Cache-Control', 'private, no-store'))
            ->where('operation', '.*')
            ->middleware(EnsureAccountsAccess::class);
        Route::post('/district-reports/{version}/approve', [DistrictReportController::class, 'approve'])->middleware(EnsureAccountsAccess::class);
        Route::post('/district-reports/{version}/send', [DistrictReportController::class, 'send'])->middleware(EnsureAccountsAccess::class);
        Route::get('/dashboard/summary', DashboardSummaryController::class);
        Route::put('/dashboard/targets', [DashboardTargetsController::class, 'update'])->middleware(['throttle:10,1']);
        // Office guidance published to farmers by barangay; separate from cases and reports.
        Route::prefix('/farmer-broadcasts')->middleware('farmer.feature:advisories')->group(function () {
            Route::get('/', [FarmerBroadcastController::class, 'index']);
            Route::post('/', [FarmerBroadcastController::class, 'store'])->middleware('throttle:20,1');
            Route::post('/translate', [FarmerBroadcastController::class, 'translate'])->middleware('throttle:20,1');
            Route::post('/{broadcast}/retire', [FarmerBroadcastController::class, 'retire'])->whereUuid('broadcast')->middleware('throttle:20,1');
        });
        Route::get('/advisories', [AdvisoryController::class, 'index'])
            ->name('api.v1.advisories.index');
        Route::post('/advisories', [AdvisoryController::class, 'store'])
            ->name('api.v1.advisories.store');
        Route::get('/advisories/{advisory}', [AdvisoryController::class, 'show'])
            ->name('api.v1.advisories.show');
        // Resolved with archived rows so editing or deleting one answers a clear 422 or an idempotent 200, not a 404.
        Route::patch('/advisories/{advisory}', [AdvisoryController::class, 'update'])
            ->withTrashed()
            ->name('api.v1.advisories.update');
        Route::delete('/advisories/{advisory}', [AdvisoryController::class, 'destroy'])
            ->withTrashed()
            ->name('api.v1.advisories.destroy');
        Route::post('/advisories/{advisory}/validate', [AdvisoryController::class, 'validate'])
            ->name('api.v1.advisories.validate');
        Route::post('/advisories/{advisory}/retire', [AdvisoryController::class, 'retire'])
            ->name('api.v1.advisories.retire');
        Route::match(['patch', 'post'], '/advisories/{advisory}/status', [AdvisoryController::class, 'setStatus'])
            ->name('api.v1.advisories.status');
        Route::get('/field-reporters', FieldReporterController::class);
        Route::get('/me/notification-preferences', [NotificationPreferencesController::class, 'show'])
            ->name('api.v1.me.notification-preferences.show');
        Route::patch('/me/notification-preferences', [NotificationPreferencesController::class, 'update'])
            ->middleware('throttle:30,1')
            ->name('api.v1.me.notification-preferences.update');
        Route::get('/notifications', [NotificationController::class, 'index']);
        Route::post('/notifications/read-all', [NotificationController::class, 'markAllAsRead']);
        Route::patch('/notifications', [NotificationController::class, 'bulkUpdate'])
            ->middleware('throttle:30,1')
            ->name('api.v1.notifications.bulk-update');
        Route::patch('/notifications/{notification}/read', [NotificationController::class, 'markRead']);
        Route::patch('/notifications/{notification}', [NotificationController::class, 'update'])
            ->name('api.v1.notifications.update');
        Route::get('/reports', [ReportController::class, 'index']);
        Route::get('/reports/export', ReportExportController::class)
            ->name('api.v1.reports.export');
        Route::get('/reports/rssi-weekly/export', WeeklyRssiExportController::class)
            ->name('api.v1.reports.rssi-weekly.export');
        Route::get('/reports/documents/report/pdf', ReportDocumentController::class)
            ->name('api.v1.reports.documents.pdf');
        Route::get('/reports/documents/report', ReportDocumentController::class)
            ->name('api.v1.reports.documents');
        Route::get('/reports/summary', MonthlyReportSummaryController::class)
            ->name('api.v1.reports.summary');
        Route::get('/reports/analytics', ReportAnalyticsController::class)
            ->name('api.v1.reports.analytics');
        Route::get('/reports/map', MapReportController::class)
            ->name('api.v1.reports.map');
        Route::get('/field-surveys', FieldSurveyMapController::class)
            ->middleware('throttle:30,1')
            ->name('api.v1.field-surveys.index');
        // Farmer requests are community triage, apart from the report queue and every KPI.
        Route::prefix('/farmer-inquiries')->middleware('farmer.feature:inquiries')->group(function () {
            Route::get('/', [FarmerInquiryController::class, 'index']);
            Route::get('/export', [FarmerInquiryController::class, 'export'])->middleware('throttle:10,1')->name('api.v1.farmer-inquiries.export');
            Route::get('/{inquiry}', [FarmerInquiryController::class, 'show'])->whereUuid('inquiry');
            Route::post('/{inquiry}/review', [FarmerInquiryController::class, 'startReview'])->whereUuid('inquiry')->middleware('throttle:60,1');
            Route::post('/{inquiry}/replies', [FarmerInquiryController::class, 'reply'])->whereUuid('inquiry')->middleware('throttle:30,1');
            Route::post('/{inquiry}/followups', [FarmerInquiryFollowupController::class, 'ask'])->whereUuid('inquiry')->middleware('throttle:30,1');
            Route::post('/{inquiry}/followups/{round}/withdraw', [FarmerInquiryFollowupController::class, 'withdraw'])->whereUuid(['inquiry', 'round'])->middleware('throttle:30,1');
            Route::get('/{inquiry}/followups/{round}/photo', [FarmerInquiryFollowupController::class, 'officePhoto'])->whereUuid(['inquiry', 'round']);
            Route::get('/{inquiry}/photos/{position}', [FarmerInquiryController::class, 'photo'])->whereUuid('inquiry')->whereNumber('position');
        });
        Route::get('/reports/field-validation-queue', FieldValidationQueueController::class)
            ->name('api.v1.reports.field-validation-queue');
        Route::get('/reports/{report}/image', ReportImageController::class)
            ->name('api.v1.reports.image');
        Route::get('/reports/{report}/validation-photo', FieldValidationPhotoController::class)
            ->name('api.v1.reports.validation-photo');
        Route::get('/reports/{report}/validation-rounds/{assignment}/photo', [ValidationRoundController::class, 'photo'])
            ->name('api.v1.reports.validation-rounds.photo');
        Route::get('/reports/{report}/referral/summary', ReferralSummaryController::class)
            ->name('api.v1.reports.referral.summary');
        Route::get('/reports/{report}/referral-summary', ReferralSummaryController::class)
            ->name('api.v1.reports.referral-summary');
        // Retired clients cannot create or advance an expert consult.
        Route::match(['post', 'delete'], '/reports/{report}/referral/{operation?}', fn () => response()->json(['message' => 'The in-system expert workflow was retired.'], 410)
        )->where('operation', '.*');
        Route::get('/reports/{report}/possible-matches', ReportPossibleMatchesController::class)
            ->name('api.v1.reports.possible-matches');
        Route::post('/reports/{report}/possible-matches/{candidate}/dismiss', [ReportDuplicateDismissalController::class, 'store']);
        Route::delete('/reports/{report}/possible-matches/{candidate}/dismiss', [ReportDuplicateDismissalController::class, 'destroy']);
        Route::get('/reports/{report}', [ReportController::class, 'show']);
        Route::post('/reports/{report}/aerial-analyses', [ReportAerialAnalysisController::class, 'store'])
            ->middleware('throttle:6,1')
            ->name('api.v1.reports.aerial-analyses.store');
        Route::get('/reports/{report}/aerial-analyses/{analysis}/image', [ReportAerialAnalysisController::class, 'image'])
            ->name('api.v1.reports.aerial-analyses.image');
        Route::get('/reports/{report}/aerial-analyses/{analysis}/mask', [ReportAerialAnalysisController::class, 'mask'])
            ->name('api.v1.reports.aerial-analyses.mask');
        Route::delete('/reports/{report}/aerial-analyses/{analysis}', [ReportAerialAnalysisController::class, 'destroy'])
            ->name('api.v1.reports.aerial-analyses.destroy');
        Route::post('/reports/{report}/aerial-analyses/{analysis}/restore', [ReportAerialAnalysisController::class, 'restore'])
            ->name('api.v1.reports.aerial-analyses.restore');
        Route::put('/reports/{report}/affected-fields', UpdateReportAffectedFieldsController::class)
            ->name('api.v1.reports.affected-fields.update');
        Route::post('/reports/{report}/harvest-outcome', [ReportHarvestOutcomeController::class, 'store'])
            ->middleware('throttle:30,1')
            ->name('api.v1.reports.harvest-outcome.store');
        Route::put('/reports/{report}/harvest-outcome', [ReportHarvestOutcomeController::class, 'update'])
            ->middleware('throttle:30,1')
            ->name('api.v1.reports.harvest-outcome.update');
        Route::patch('/reports/{report}/priority', [ReportController::class, 'priority']);
        Route::patch('/reports/{report}/review', ReviewReportController::class);
        Route::patch('/reports/{report}/validation-rounds/{assignment}', [ValidationRoundController::class, 'update'])
            ->name('api.v1.reports.validation-rounds.update');
        Route::post('/reports/{report}/validation-rounds/{assignment}/withdraw', [ValidationRoundController::class, 'withdraw'])
            ->name('api.v1.reports.validation-rounds.withdraw');
        Route::post('/reports/{report}/detail-requests', [ReportDetailRequestController::class, 'store'])
            ->name('api.v1.reports.detail-requests.store');
        Route::post('/reports/{report}/detail-requests/{uuid}/withdraw', [ReportDetailRequestController::class, 'withdraw'])
            ->name('api.v1.reports.detail-requests.withdraw');
        // Office-only link between a case and registered farmers; separate from the typed farmer name.
        Route::get('/reports/{report}/farmers', [ReportFarmerController::class, 'index'])
            ->name('api.v1.reports.farmers.index');
        Route::post('/reports/{report}/farmers', [ReportFarmerController::class, 'store'])
            ->middleware('throttle:30,1')
            ->name('api.v1.reports.farmers.store');
        Route::delete('/reports/{report}/farmers/{farmer}', [ReportFarmerController::class, 'destroy'])
            ->whereUuid('farmer')
            ->middleware('throttle:30,1')
            ->name('api.v1.reports.farmers.destroy');
        Route::get('/reports/{report}/farmer-suggestions', [ReportFarmerController::class, 'suggestions'])
            ->middleware('throttle:30,1')
            ->name('api.v1.reports.farmer-suggestions');
        Route::get('/reports/{report}/farmer-search', [ReportFarmerController::class, 'search'])
            ->middleware('throttle:30,1')
            ->name('api.v1.reports.farmer-search');
        Route::post('/reports/{report}/review-claim', [ReportReviewClaimController::class, 'store'])
            ->name('api.v1.reports.review-claim.store');
        Route::delete('/reports/{report}/review-claim', [ReportReviewClaimController::class, 'destroy'])
            ->name('api.v1.reports.review-claim.destroy');
        Route::post('/reports/{report}/open', OpenReportController::class)
            ->name('api.v1.reports.open');
        Route::post('/reports/{report}/duplicate-link', [LinkDuplicateReportController::class, 'store'])
            ->name('api.v1.reports.duplicate-link');
        Route::delete('/reports/{report}/duplicate-link', [LinkDuplicateReportController::class, 'destroy'])
            ->name('api.v1.reports.duplicate-unlink');

    });

    Route::get('/mobile/auth/devices', [MobileAuthController::class, 'devices'])
        ->middleware('mobile.token')
        ->name('api.v1.mobile.auth.devices');
    Route::delete('/mobile/auth/devices/{device}', [MobileAuthController::class, 'revokeDevice'])
        ->middleware('mobile.token')
        ->name('api.v1.mobile.auth.devices.revoke')
        ->whereNumber('device');
    Route::post('/mobile/auth/enroll', [MobileAuthController::class, 'enroll'])
        ->middleware('mobile.token')
        ->name('api.v1.mobile.auth.enroll');
    Route::delete('/mobile/auth/logout', [MobileAuthController::class, 'logout'])
        ->middleware('mobile.token');
});

// Intake routes look a resend up by client key before the access checks, so a
// record the office already accepted is never refused after a lost reply.
Route::prefix('v1')->middleware(['auth:sanctum', 'verified', 'mobile.token'])->group(function () {
    // Farmer requests: own records only, behind the farmer:inquiry ability and its kill-switch.
    Route::prefix('/mobile/farmer/inquiries')
        ->middleware(['access.identity', 'farmer.feature:inquiries', 'abilities:farmer:inquiry'])
        ->group(function () {
            Route::get('/', [MobileFarmerInquiryController::class, 'index']);
            Route::post('/', [MobileFarmerInquiryController::class, 'store'])->middleware('throttle:20,1');
            Route::get('/{inquiry}', [MobileFarmerInquiryController::class, 'show'])->whereUuid('inquiry');
            Route::post('/{inquiry}/photos', [MobileFarmerInquiryController::class, 'addPhoto'])->whereUuid('inquiry')->middleware('throttle:20,1');
            Route::post('/{inquiry}/followups/{round}/answer', [FarmerInquiryFollowupController::class, 'answer'])->whereUuid(['inquiry', 'round'])->middleware('throttle:20,1');
            Route::get('/{inquiry}/followups/{round}/photo', [FarmerInquiryFollowupController::class, 'farmerPhoto'])->whereUuid(['inquiry', 'round']);
            Route::get('/{inquiry}/photos/{position}', [MobileFarmerInquiryController::class, 'photo'])->whereUuid('inquiry')->whereNumber('position');
        });
    Route::get('/mobile/cane-reference', MobileCaneReferenceController::class)
        ->middleware(['throttle:60,1', 'inspector.access', 'access.identity', 'abilities:report:submit'])
        ->name('api.v1.mobile.cane-reference.show');
    Route::post('/mobile/field-surveys', MobileFieldSurveyController::class)
        ->middleware(['throttle:30,1', 'intake.replay:survey', 'inspector.access', 'access.identity', 'abilities:report:submit'])
        ->name('api.v1.mobile.field-surveys.store');
    Route::post('/mobile/reports', [MobileReportController::class, 'store'])
        ->middleware(['throttle:30,1', 'intake.replay:report', 'inspector.access', 'access.identity', 'abilities:report:submit']);
    Route::post('/mobile/assignments/{assignment}/completion', MobileFieldValidationCompletionController::class)
        ->middleware(['throttle:30,1', 'intake.replay:completion', 'inspector.access', 'access.identity', 'abilities:assignment:complete']);
    Route::post('/mobile/reports/{report_uuid}/detail-requests/{uuid}/response', MobileReportDetailRequestResponseController::class)
        ->middleware(['throttle:30,1', 'intake.replay:detail_response', 'inspector.access', 'access.identity', 'abilities:report:submit'])
        ->name('api.v1.mobile.reports.detail-requests.response');
    Route::post('/mobile/assignments/{assignment}/aerial-analyses', [MobileAssignmentAerialAnalysisController::class, 'store'])
        ->middleware(['throttle:6,1', 'intake.replay:aerial', 'inspector.access', 'access.identity', 'abilities:assignment:complete'])
        ->name('api.v1.mobile.assignments.aerial-analyses.store');
    // Push registration and preferences serve farmers and inspectors alike, so they sit outside inspector.access.
    Route::middleware(['access.identity', 'abilities:device:write'])->group(function () {
        Route::put('/mobile/devices/{installation_id}', [MobileDeviceController::class, 'upsert'])
            ->middleware('throttle:20,1')
            ->name('api.v1.mobile.devices.upsert');
        Route::delete('/mobile/devices/{installation_id}', [MobileDeviceController::class, 'destroy'])
            ->middleware('throttle:20,1')
            ->name('api.v1.mobile.devices.destroy');
        Route::get('/mobile/me/notification-preferences', [NotificationPreferencesController::class, 'show'])
            ->name('api.v1.mobile.me.notification-preferences.show');
        Route::patch('/mobile/me/notification-preferences', [NotificationPreferencesController::class, 'update'])
            ->middleware('throttle:30,1')
            ->name('api.v1.mobile.me.notification-preferences.update');
    });
    Route::get('/mobile/farmer/advisories', [MobileFarmerAdvisoryController::class, 'index'])
        ->middleware(['access.identity', 'farmer.feature:advisories', 'abilities:farmer:advisory']);
    // A farmer's own home barangay and language: account data, so it needs no feature ability.
    Route::patch('/mobile/farmer/profile', [MobileFarmerAdvisoryController::class, 'profile'])
        ->middleware(['access.identity', 'abilities:account:security', 'throttle:20,1']);
});

Route::prefix('v1')->middleware(['auth:sanctum', 'verified', 'mobile.token', 'inspector.access', 'access.identity'])->group(function () {
    Route::get('/mobile/reports/possible-matches', MobilePossibleRecentMatchesController::class)
        ->middleware(['abilities:report:submit'])
        ->name('api.v1.mobile.reports.possible-matches');
    Route::get('/mobile/farmers/lookup', MobileFarmerLookupController::class)
        ->middleware(['abilities:report:submit', 'throttle:30,1'])
        ->name('api.v1.mobile.farmers.lookup');
    Route::get('/mobile/reports/statuses', MobileReportStatusController::class)
        ->middleware(['abilities:report:status']);
    Route::get('/mobile/map-tiles/{z}/{x}/{y}.png', MobileMapTileController::class)
        ->middleware(['abilities:report:status'])
        ->whereNumber(['z', 'x', 'y'])
        ->name('api.v1.mobile.map-tiles');
    Route::get('/mobile/field-surveys/office-status', MobileFieldSurveyOfficeStatusController::class)
        ->middleware(['abilities:report:status'])
        ->name('api.v1.mobile.field-surveys.office-status');
    Route::get('/mobile/assignments/{assignment}/field-map', MobileAssignmentFieldMapController::class)
        ->middleware(['abilities:assignment:read'])
        ->name('api.v1.mobile.assignments.field-map');
    Route::get('/mobile/assignments', MobileFieldValidationAssignmentController::class)
        ->middleware(['abilities:assignment:read']);
    Route::get('/mobile/assignments/{assignment}/previous-evidence-photo', MobilePreviousEvidencePhotoController::class)
        ->middleware(['abilities:assignment:read'])
        ->name('api.v1.mobile.assignments.previous-evidence-photo');
    Route::get('/mobile/assignments/{assignment}/report-photo', MobileReportPhotoController::class)
        ->middleware(['abilities:assignment:read'])
        ->name('api.v1.mobile.assignments.report-photo');
    Route::get('/mobile/assignments/{assignment}/aerial-preview', [MobileAssignmentAerialMediaController::class, 'preview'])
        ->middleware(['abilities:assignment:read'])
        ->name('api.v1.mobile.assignments.aerial-preview');
    Route::get('/mobile/assignments/{assignment}/aerial-overlay', [MobileAssignmentAerialMediaController::class, 'overlay'])
        ->middleware(['abilities:assignment:read'])
        ->name('api.v1.mobile.assignments.aerial-overlay');
});

Route::prefix('v2')->middleware(['auth:sanctum', 'verified', 'mobile.token'])->group(function () {
    Route::post('/mobile/reports', [MobileV2ReportController::class, 'store'])
        ->middleware(['throttle:30,1', 'intake.replay:report', 'inspector.access', 'abilities:report:submit'])
        ->name('api.v2.mobile.reports.store');
});

Route::prefix('v2')->middleware(['auth:sanctum', 'verified', 'mobile.token', 'inspector.access'])->group(function () {
    Route::get('/mobile/reports/statuses', MobileReportStatusController::class)
        ->middleware(['abilities:report:status'])
        ->name('api.v2.mobile.reports.statuses');
});

Route::prefix('v3')->middleware(['auth:sanctum', 'verified', 'mobile.token'])->group(function () {
    Route::post('/mobile/reports', [MobileV3ReportController::class, 'store'])
        ->middleware(['throttle:30,1', 'intake.replay:report', 'inspector.access', 'abilities:report:submit'])
        ->name('api.v3.mobile.reports.store');
});

Route::prefix('v3')->middleware(['auth:sanctum', 'verified', 'mobile.token', 'inspector.access'])->group(function () {
    Route::get('/mobile/reports/statuses', MobileReportStatusController::class)
        ->middleware(['abilities:report:status'])
        ->name('api.v3.mobile.reports.statuses');
});

// The notification feed serves inspectors and, behind its own switch, farmers the office linked to a case.
// A farmer must not pass inspector.access, so these routes sit in their own group.
Route::prefix('v1')->middleware(['auth:sanctum', 'verified', 'mobile.token', 'mobile.notifications', 'access.identity'])->group(function () {
    Route::get('/mobile/notifications', MobileNotificationController::class)
        ->middleware(['ability:notification:read,farmer:notification']);
    Route::post('/mobile/notifications/read-all', [MobileNotificationController::class, 'markAllAsRead'])
        ->middleware(['ability:notification:read,farmer:notification'])
        ->name('api.v1.mobile.notifications.read-all');
    Route::patch('/mobile/notifications/{notification}/read', [MobileNotificationController::class, 'markRead'])
        ->middleware(['ability:notification:read,farmer:notification'])
        ->name('api.v1.mobile.notifications.read');
    Route::patch('/mobile/notifications/{notification}', [MobileNotificationController::class, 'update'])
        ->middleware(['ability:notification:read,farmer:notification'])
        ->name('api.v1.mobile.notifications.update');
});
