<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\UpdateNotificationPreferencesRequest;
use App\Models\User;
use App\Notifications\NotificationPreferences;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Shared by the web session route and its mobile mirror. */
class NotificationPreferencesController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        return $this->respond($request->user());
    }

    public function update(UpdateNotificationPreferencesRequest $request): JsonResponse
    {
        NotificationPreferences::update($request->user(), $request->validated());

        return $this->respond($request->user());
    }

    private function respond(User $user): JsonResponse
    {
        return response()->json(['data' => NotificationPreferences::effective($user)])
            ->header('Cache-Control', 'private, no-store');
    }
}
