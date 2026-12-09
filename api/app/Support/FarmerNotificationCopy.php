<?php

namespace App\Support;

use App\Models\User;

/**
 * Everything a farmer reads that the server writes: inbox items, lock-screen
 * pushes and the account notice. Tone: short, calm, no jargon, "the office",
 * never the inspector, and never a promise about the outcome.
 *
 * TAGALOG COPY FOR APPROVAL
 * Every Tagalog string below is a draft. The product owner approves them before
 * the switch caneguard.farmer.notifications_enabled is turned on. They are
 * listed in the PR description under "Tagalog copy for approval"; change them
 * here and nowhere else.
 */
final class FarmerNotificationCopy
{
    public const LANGUAGES = ['tl', 'en'];

    /** Tagalog unless the farmer chose English. */
    public const DEFAULT_LANGUAGE = 'tl';

    /**
     * %s is the case reference code, %d a count.
     *
     * @var array<string, array<string, array<string, string>>>
     */
    private const COPY = [
        'advisory_available' => [
            'en' => [
                'title' => 'Advice from the office',
                'message' => 'The office has advice for your farm (%s). Tap to read.',
                'push_title' => 'Advice from the office',
                'push_body' => '%s: the office has advice for your farm',
                'push_group' => '%d pieces of advice from the office',
            ],
            // --- TAGALOG (draft, needs approval) ---
            'tl' => [
                'title' => 'May payo mula sa opisina',
                'message' => 'May payo ang opisina para sa inyong bukid (%s). I-tap para basahin.',
                'push_title' => 'May payo mula sa opisina',
                'push_body' => '%s: may payo ang opisina para sa inyong bukid',
                'push_group' => '%d payo mula sa opisina',
            ],
        ],
        'farmer_inquiry_reply' => [
            'en' => [
                'title' => 'Reply from the office',
                'message' => 'The office replied to your request. Tap to read.',
                'push_title' => 'Reply from the office',
                'push_body' => 'The office replied to your request',
                'push_group' => '%d replies from the office',
            ],
            // --- TAGALOG (draft, needs approval) ---
            'tl' => [
                'title' => 'Sagot mula sa opisina',
                'message' => 'Sumagot ang opisina sa inyong kahilingan. I-tap para basahin.',
                'push_title' => 'Sagot mula sa opisina',
                'push_body' => 'Sumagot ang opisina sa inyong kahilingan',
                'push_group' => '%d sagot mula sa opisina',
            ],
        ],
        'farmer_inquiry_followup' => [
            'en' => [
                'title' => 'Question from the office',
                'message' => 'The office asked about your request. Tap to read.',
                'push_title' => 'Question from the office',
                'push_body' => 'The office asked about your request',
                'push_group' => '%d questions from the office',
            ],
            // Tagalog draft, subject to the notification copy approval.
            'tl' => [
                'title' => 'Tanong mula sa opisina',
                'message' => 'May tanong ang opisina tungkol sa inyong kahilingan. I-tap para basahin.',
                'push_title' => 'Tanong mula sa opisina',
                'push_body' => 'May tanong ang opisina tungkol sa inyong kahilingan',
                'push_group' => '%d tanong mula sa opisina',
            ],
        ],
        'farmer_broadcast' => [
            'en' => [
                'title' => 'New office advisory',
                'message' => 'The office shared a new farm advisory. Tap to read.',
                'push_title' => 'New office advisory',
                'push_body' => 'Office guidance is available',
                'push_group' => '%d new office advisories',
            ],
            // --- TAGALOG (draft, needs approval) ---
            'tl' => [
                'title' => 'Bagong payo mula sa opisina',
                'message' => 'Nagbahagi ang opisina ng bagong payo para sa bukid. I-tap para basahin.',
                'push_title' => 'Bagong payo mula sa opisina',
                'push_body' => 'May bagong payo mula sa opisina',
                'push_group' => '%d bagong payo mula sa opisina',
            ],
        ],
        'office_review_completed' => [
            'en' => [
                'title' => 'The office finished checking',
                'message' => 'The office finished its review of %s.',
                'push_title' => 'The office finished checking',
                'push_body' => '%s: the office finished its review',
                'push_group' => '%d reviews finished by the office',
            ],
            // --- TAGALOG (draft, needs approval) ---
            'tl' => [
                'title' => 'Tapos na ang pagsusuri ng opisina',
                'message' => 'Natapos na ng opisina ang pagsusuri sa %s.',
                'push_title' => 'Tapos na ang pagsusuri ng opisina',
                'push_body' => '%s: natapos na ng opisina ang pagsusuri',
                'push_group' => '%d pagsusuring natapos ng opisina',
            ],
        ],
    ];

    /** @var array<string, string> */
    private const SUMMARY = [
        'en' => '%d updates while you were away',
        // --- TAGALOG (draft, needs approval) ---
        'tl' => '%d update habang wala kayo',
    ];

    /**
     * Shown on the farmer's account: the link is personal data, so the farmer
     * is told it can happen and how to have it removed.
     *
     * @var array<string, string>
     */
    private const CASE_LINK_NOTICE = [
        'en' => 'Your inspector or the office may connect your account to a visit. When they do, you get the office\'s advice and review updates for that visit. You can ask the office to remove the connection.',
        // --- TAGALOG (draft, needs approval) ---
        'tl' => 'Maaaring ikonekta ng inyong inspektor o ng opisina ang inyong account sa isang pagbisita. Kapag nagawa nila ito, matatanggap ninyo ang mga payo at update ng opisina para sa pagbisitang iyon. Maaari ninyong hilingin sa opisina na alisin ang koneksyon.',
    ];

    public static function languageFor(?User $user): string
    {
        $language = $user?->preferred_language;

        return in_array($language, self::LANGUAGES, true) ? $language : self::DEFAULT_LANGUAGE;
    }

    /** @return array{title: string, message: string} */
    public static function item(string $eventType, ?User $user, string $referenceCode): array
    {
        $copy = self::COPY[$eventType][self::languageFor($user)];

        return ['title' => $copy['title'], 'message' => sprintf($copy['message'], $referenceCode)];
    }

    /** @return array{title: string, body: string} */
    public static function push(string $eventType, ?User $user, ?string $referenceCode): array
    {
        $copy = self::COPY[$eventType][self::languageFor($user)];

        return [
            'title' => $copy['push_title'],
            'body' => sprintf($copy['push_body'], $referenceCode !== null && $referenceCode !== '' ? $referenceCode : '—'),
        ];
    }

    public static function pushGroup(string $eventType, ?User $user, int $count): string
    {
        return sprintf(self::COPY[$eventType][self::languageFor($user)]['push_group'], $count);
    }

    public static function pushSummary(?User $user, int $count): string
    {
        return sprintf(self::SUMMARY[self::languageFor($user)], $count);
    }

    /** @return array{en: string, tl: string, language: string} */
    public static function caseLinkNotice(?User $user): array
    {
        return [...self::CASE_LINK_NOTICE, 'language' => self::languageFor($user)];
    }

    /** Every Tagalog string with its English pair, for the approval list. @return array<string, array{en: string, tl: string}> */
    public static function approvalList(): array
    {
        $rows = [];
        foreach (self::COPY as $event => $languages) {
            foreach ($languages['en'] as $key => $english) {
                $rows["{$event}.{$key}"] = ['en' => $english, 'tl' => $languages['tl'][$key]];
            }
        }
        $rows['summary'] = ['en' => self::SUMMARY['en'], 'tl' => self::SUMMARY['tl']];
        $rows['case_link_notice'] = ['en' => self::CASE_LINK_NOTICE['en'], 'tl' => self::CASE_LINK_NOTICE['tl']];

        return $rows;
    }
}
