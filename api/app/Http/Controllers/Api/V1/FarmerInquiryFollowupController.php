<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Farmer\StoreFarmerInquiryPhoto;
use App\Http\Controllers\Controller;
use App\Models\FarmerInquiry;
use App\Models\FarmerInquiryFollowup;
use App\Models\User;
use App\Notifications\FarmerInquiryFollowupNotification;
use App\Notifications\Push\ExpoPushChannel;
use App\Notifications\Push\PushEligibility;
use App\Security\FarmerCaseAccess;
use App\Support\FarmerAccess;
use App\Support\FarmerInquiryPresenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Notifications\Channels\DatabaseChannel;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

class FarmerInquiryFollowupController extends Controller
{
    private function office(string $uuid): FarmerInquiry
    {
        $inquiry = FarmerInquiry::query()->where('uuid', $uuid)->lockForUpdate()->firstOrFail();
        Gate::authorize('respond', $inquiry);

        return $inquiry;
    }

    private function owned(Request $request, string $uuid): FarmerInquiry
    {
        abort_unless($request->user()->role === User::ROLE_FARMER, 403);

        return FarmerInquiry::query()->where('uuid', $uuid)->where('user_id', $request->user()->id)->lockForUpdate()->firstOrFail();
    }

    public function ask(Request $request, string $inquiry): JsonResponse
    {
        $input = $request->validate([
            'expected_lock_version' => ['required', 'integer', 'min:1'],
            'client_uuid' => ['required', 'uuid'],
            'requested' => ['required', Rule::in(['information', 'photo', 'both'])],
            'prompt' => ['required', 'string', 'max:1000'],
        ]);
        abort_if(trim($input['prompt']) === '', 422, 'Write a prompt.');
        $record = DB::transaction(function () use ($inquiry, $input): FarmerInquiry {
            $record = $this->office($inquiry);
            if ($record->followups()->where('ask_key', $input['client_uuid'])->exists()) {
                return $record;
            }
            if (! config('caneguard.farmer.followups_enabled')) {
                abort(response()->json(['code' => 'FOLLOWUPS_PAUSED', 'message' => 'New follow-ups are paused.'], 503));
            }
            abort_if($record->lock_version !== $input['expected_lock_version'], 409, 'This request changed. Reload it and try again.');
            abort_if($record->status !== FarmerInquiry::STATUS_REVIEWING, 409, 'Start reviewing before asking for more.');
            abort_if($record->followups()->whereNull('answered_at')->whereNull('withdrawn_at')->exists(), 409, 'There is already an active ask.');
            $round = $record->followups()->create(['ask_key' => $input['client_uuid'], 'requested' => $input['requested'], 'prompt' => trim($input['prompt'])]);
            $record->increment('lock_version');
            $farmer = $record->farmer;
            if (FarmerAccess::notificationsEnabled() && FarmerCaseAccess::isEligibleFarmer($farmer)) {
                $notification = new FarmerInquiryFollowupNotification($farmer, $record->uuid, $round->uuid);
                app(DatabaseChannel::class)->send($farmer, $notification);
                DB::afterCommit(function () use ($farmer, $record, $notification): void {
                    try {
                        if (app(PushEligibility::class)->forNewInquiryReply($farmer, $record->uuid)) {
                            app(ExpoPushChannel::class)->send($farmer, $notification);
                        }
                    } catch (\Throwable $exception) {
                        report($exception);
                    }
                });
            }

            return $record;
        });

        return response()->json(['data' => FarmerInquiryPresenter::office($record->load(['farmer', 'photos', 'replies.author', 'reviewer', 'followups']))]);
    }

    public function withdraw(Request $request, string $inquiry, string $round): JsonResponse
    {
        $input = $request->validate(['expected_lock_version' => ['required', 'integer', 'min:1']]);
        $record = DB::transaction(function () use ($inquiry, $round, $input): FarmerInquiry {
            $record = $this->office($inquiry);
            abort_if($record->lock_version !== $input['expected_lock_version'], 409, 'This request changed. Reload it and try again.');
            $followup = $record->followups()->where('uuid', $round)->firstOrFail();
            abort_if($followup->answered_at !== null || $followup->withdrawn_at !== null || $record->status === FarmerInquiry::STATUS_REPLIED, 409, 'This ask is no longer active.');
            $followup->update(['withdrawn_at' => now()]);
            $record->increment('lock_version');

            return $record;
        });

        return response()->json(['data' => FarmerInquiryPresenter::office($record->load(['farmer', 'photos', 'replies.author', 'reviewer', 'followups']))]);
    }

    public function answer(Request $request, string $inquiry, string $round, StoreFarmerInquiryPhoto $photos): JsonResponse
    {
        $input = $request->validate(['client_uuid' => ['required', 'uuid'], 'body' => ['nullable', 'string', 'max:500'], 'photo' => ['nullable', 'file']]);
        $body = trim((string) ($input['body'] ?? ''));
        abort_if($body === '' && ! $request->hasFile('photo'), 422, 'Write a response or attach a photo.');
        $stored = null;
        try {
            $record = DB::transaction(function () use ($request, $inquiry, $round, $input, $body, $photos, &$stored): FarmerInquiry {
                $record = $this->owned($request, $inquiry);
                $followup = $record->followups()->where('uuid', $round)->firstOrFail();
                if ($followup->answer_key === $input['client_uuid']) {
                    return $record;
                }
                abort_if($followup->answered_at !== null || $followup->withdrawn_at !== null || $record->status === FarmerInquiry::STATUS_REPLIED, 409, 'This ask is no longer active.');
                abort_if($record->followups()->where('answer_key', $input['client_uuid'])->exists(), 409, 'This response key is already in use.');
                if ($request->hasFile('photo')) {
                    $stored = $photos->handle($request->file('photo'), $record->uuid, 0);
                }
                $followup->update([
                    'answer_key' => $input['client_uuid'], 'answer' => $body !== '' ? $body : null, 'answered_at' => now(),
                    'photo_path' => $stored['path'] ?? null, 'photo_mime_type' => $stored['mime_type'] ?? null, 'photo_size_bytes' => $stored['size_bytes'] ?? null,
                ]);
                $record->increment('lock_version');

                return $record;
            });
        } catch (\Throwable $exception) {
            if ($stored !== null) {
                Storage::disk('local')->delete($stored['path']);
            }
            throw $exception;
        }

        return response()->json(['data' => FarmerInquiryPresenter::farmer($record->load(['photos', 'replies', 'followups']))]);
    }

    public function officePhoto(string $inquiry, string $round): StreamedResponse
    {
        $record = FarmerInquiry::query()->where('uuid', $inquiry)->firstOrFail();
        Gate::authorize('view', $record);

        return $this->photo($record->followups()->where('uuid', $round)->firstOrFail());
    }

    public function farmerPhoto(Request $request, string $inquiry, string $round): StreamedResponse
    {
        return $this->photo($this->owned($request, $inquiry)->followups()->where('uuid', $round)->firstOrFail());
    }

    private function photo(FarmerInquiryFollowup $followup): StreamedResponse
    {
        abort_if($followup->photo_path === null || ! Storage::disk('local')->exists($followup->photo_path), 404);

        return Storage::disk('local')->response($followup->photo_path, null, ['Content-Type' => $followup->photo_mime_type, 'Cache-Control' => 'private, max-age=300', 'X-Content-Type-Options' => 'nosniff']);
    }
}
