<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Auth\RecordSecurityAudit;
use App\Http\Controllers\Controller;
use App\Models\ReportAerialAnalysis;
use App\Models\SecurityAudit;
use App\Support\AerialSwitch;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/** Admin on/off for the aerial check. The server install flag stays the capability gate. */
final class AerialAnalysisSettingsController extends Controller
{
    /** @return array{model_configured: bool, storage_writable: bool, timeout_seconds: int} */
    private function readiness(): array
    {
        $modelPath = config('caneguard.aerial.model_path');
        $storageDir = Storage::disk('local')->path('aerial');

        return [
            'model_configured' => is_string($modelPath) && $modelPath !== '' && is_file($modelPath) && is_readable($modelPath),
            'storage_writable' => is_dir($storageDir) && is_writable($storageDir),
            'timeout_seconds' => (int) config('caneguard.aerial.timeout_seconds', 60),
        ];
    }

    public function show(): JsonResponse
    {
        return response()->json(['data' => [
            'installed' => AerialSwitch::installed(),
            'enabled' => AerialSwitch::switchedOn(),
            'model_version' => (string) config('caneguard.aerial.model_version', 'aerial-v3'),
            'retention_days' => (int) config('caneguard.aerial.removed_retention_days', 30),
            'counts' => [
                'active' => ReportAerialAnalysis::query()->whereNull('removed_at')->count(),
                'removed' => ReportAerialAnalysis::query()->whereNotNull('removed_at')->count(),
            ],
            'readiness' => $this->readiness(),
        ]]);
    }

    public function update(Request $request, RecordSecurityAudit $audits): JsonResponse
    {
        $input = $request->validate(['enabled' => ['required', 'boolean']]);
        abort_unless(AerialSwitch::installed(), 409, 'The aerial check is not installed on this server.');

        // Turning it on with a missing model or unwritable storage would only fail later, photo by photo.
        $readiness = $this->readiness();
        if ((bool) $input['enabled'] && (! $readiness['model_configured'] || ! $readiness['storage_writable'])) {
            $audits->handle(SecurityAudit::ACTION_AERIAL_SWITCH, SecurityAudit::OUTCOME_FAILURE, actor: $request->user(), metadata: [
                'enabled' => true,
                'model_configured' => $readiness['model_configured'],
                'storage_writable' => $readiness['storage_writable'],
            ]);

            return response()->json([
                'message' => 'The aerial check cannot be turned on until the model file is readable and private storage is writable.',
                'code' => 'AERIAL_NOT_READY',
            ], 422);
        }

        DB::table('feature_switches')->upsert(
            [['name' => AerialSwitch::NAME, 'enabled' => (bool) $input['enabled']]],
            ['name'],
            ['enabled'],
        );
        $audits->handle(SecurityAudit::ACTION_AERIAL_SWITCH, SecurityAudit::OUTCOME_SUCCESS, actor: $request->user(), metadata: ['enabled' => (bool) $input['enabled']]);

        return $this->show();
    }
}
