<?php

namespace App\Support;

use App\Models\FarmerInquiry;
use App\Models\FarmerInquiryReply;

/** Wire shapes for a farmer request: what the farmer sees, and what the office sees. */
final class FarmerInquiryPresenter
{
    /** @return array<string, mixed> */
    public static function farmer(FarmerInquiry $inquiry, bool $list = false): array
    {
        return [
            'uuid' => $inquiry->uuid,
            'client_uuid' => $inquiry->client_uuid,
            'status' => $inquiry->status,
            'barangay' => $inquiry->barangay,
            'landmark' => $inquiry->landmark,
            'concern' => $inquiry->concern,
            'note' => $inquiry->note,
            'photos' => self::photos($inquiry, fn (int $position) => "/api/v1/mobile/farmer/inquiries/{$inquiry->uuid}/photos/{$position}"),
            // The farmer hears from "the office", never from a named person.
            'replies' => $inquiry->replies->map(fn (FarmerInquiryReply $reply) => self::reply($reply))->all(),
            ...($list ? ['followup_state' => $inquiry->followup_state] : ['followups' => self::followups($inquiry, true)]),
            'created_at' => $inquiry->created_at?->toISOString(),
            'replied_at' => $inquiry->replied_at?->toISOString(),
        ];
    }

    /** @return array<string, mixed> */
    public static function office(FarmerInquiry $inquiry, bool $list = false): array
    {
        return [
            'uuid' => $inquiry->uuid,
            'status' => $inquiry->status,
            'lock_version' => $inquiry->lock_version,
            'farmer' => ['uuid' => $inquiry->farmer->uuid, 'name' => $inquiry->farmer->name],
            'barangay' => $inquiry->barangay,
            'landmark' => $inquiry->landmark,
            'concern' => $inquiry->concern,
            'note' => $inquiry->note,
            // The phone's own on-device scan result: never confirmed, never a diagnosis.
            'ai_hint' => $inquiry->ai_label === null ? null : [
                'label' => $inquiry->ai_label,
                'confidence_percent' => $inquiry->ai_confidence_percent,
                'verified' => false,
            ],
            'photos' => self::photos($inquiry, fn (int $position) => "/api/v1/farmer-inquiries/{$inquiry->uuid}/photos/{$position}"),
            'replies' => $inquiry->replies->map(fn (FarmerInquiryReply $reply) => self::reply($reply) + ['author_name' => $reply->author?->name])->all(),
            ...($list ? ['followup_state' => $inquiry->followup_state] : ['followups' => self::followups($inquiry, false)]),
            'followups_enabled' => (bool) config('caneguard.farmer.followups_enabled'),
            'reviewed_by' => $inquiry->reviewer?->name,
            'created_at' => $inquiry->created_at?->toISOString(),
            'replied_at' => $inquiry->replied_at?->toISOString(),
        ];
    }

    /** @return array<int, array<string, mixed>> */
    private static function followups(FarmerInquiry $inquiry, bool $farmer): array
    {
        return $inquiry->followups->values()->map(function ($round, int $index) use ($inquiry, $farmer): array {
            $prefix = $farmer ? '/api/v1/mobile/farmer/inquiries' : '/api/v1/farmer-inquiries';
            $answered = $round->answered_at !== null;

            return [
                'uuid' => $round->uuid,
                'round' => $index + 1,
                'requested' => $round->requested,
                'prompt' => $round->prompt,
                'state' => $round->withdrawn_at !== null ? 'withdrawn' : ($answered ? 'answered' : 'waiting'),
                'created_at' => $round->created_at?->toISOString(),
                'withdrawn_at' => $round->withdrawn_at?->toISOString(),
                'answered_at' => $round->answered_at?->toISOString(),
                'answer' => $round->answer,
                'missing_information' => $answered && in_array($round->requested, ['information', 'both'], true) && $round->answer === null,
                'missing_photo' => $answered && in_array($round->requested, ['photo', 'both'], true) && $round->photo_path === null,
                'photo' => $round->photo_path === null ? null : [
                    'url' => "{$prefix}/{$inquiry->uuid}/followups/{$round->uuid}/photo",
                    'content_type' => $round->photo_mime_type,
                    'bytes' => (int) $round->photo_size_bytes,
                ],
            ];
        })->all();
    }

    /** @return array<string, mixed> */
    private static function reply(FarmerInquiryReply $reply): array
    {
        return [
            'uuid' => $reply->uuid,
            'kind' => $reply->kind,
            'body' => $reply->body,
            'advisory_title' => $reply->advisory_title,
            'advisory_content_snapshot' => $reply->advisory_content_snapshot,
            'officer_note' => $reply->officer_note,
            'created_at' => $reply->created_at?->toISOString(),
        ];
    }

    /** @return array<int, array{position: int, url: string, content_type: string, bytes: int}> */
    private static function photos(FarmerInquiry $inquiry, \Closure $url): array
    {
        return $inquiry->photos->map(fn ($photo) => [
            'position' => (int) $photo->position,
            'url' => $url((int) $photo->position),
            'content_type' => $photo->mime_type,
            'bytes' => (int) $photo->size_bytes,
        ])->all();
    }
}
