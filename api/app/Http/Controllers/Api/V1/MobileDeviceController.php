<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\RegisterDeviceRequest;
use App\Models\NotificationDevice;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;

class MobileDeviceController extends Controller
{
    /** Idempotent upsert. The push token is never echoed back. */
    public function upsert(RegisterDeviceRequest $request, string $installationId): JsonResponse
    {
        $attributes = $request->validated();
        $token = $attributes['expo_push_token'];
        $values = [
            'user_id' => $request->user()->getKey(),
            'expo_push_token' => $token,
            'expo_push_token_hash' => NotificationDevice::hashToken($token),
            'platform' => $attributes['platform'],
            'app_version' => $attributes['app_version'] ?? null,
            'auth_device_id' => $request->user()->currentAccessToken()?->device_id,
            'last_registered_at' => now(),
        ];

        $save = function () use ($installationId, $values): NotificationDevice {
            return DB::transaction(function () use ($installationId, $values): NotificationDevice {
                // A token that moved to a new installation (reinstall) or user leaves its old row.
                NotificationDevice::query()
                    ->where('expo_push_token_hash', $values['expo_push_token_hash'])
                    ->where('installation_id', '!=', $installationId)
                    ->delete();

                // An installation that changes hands moves to this user with the new token.
                return NotificationDevice::query()->updateOrCreate(['installation_id' => $installationId], $values);
            });
        };

        try {
            $device = $save();
        } catch (UniqueConstraintViolationException) {
            $device = $save();
        }

        return response()->json(['data' => [
            'installation_id' => $device->installation_id,
            'platform' => $device->platform,
            'app_version' => $device->app_version,
            'last_registered_at' => $device->last_registered_at->utc()->toISOString(),
        ]])->header('Cache-Control', 'private, no-store');
    }

    /** Idempotent: 204 whether or not the device was registered. Scoped to the caller. */
    public function destroy(Request $request, string $installationId): JsonResponse
    {
        $valid = Validator::make(['installation_id' => $installationId], ['installation_id' => ['uuid']]);
        if ($valid->fails()) {
            return response()->json([
                'message' => 'The given data was invalid.',
                'code' => 'VALIDATION_ERROR',
                'errors' => $valid->errors(),
            ], 422);
        }

        NotificationDevice::query()
            ->where('user_id', $request->user()->getKey())
            ->where('installation_id', $installationId)
            ->delete();

        return response()->json([], 204);
    }
}
