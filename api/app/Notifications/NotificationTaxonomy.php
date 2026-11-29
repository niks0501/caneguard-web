<?php

namespace App\Notifications;

/**
 * The single source for how the server classifies a notification: category,
 * priority and the actions a client may offer. Clients keep their own map only
 * as a fallback for rows that predate these fields.
 */
final class NotificationTaxonomy
{
    public const CATEGORY_ACTION_NEEDED = 'action_needed';

    public const CATEGORY_ADVISORY = 'advisory';

    public const CATEGORY_UPDATE = 'update';

    public const CATEGORY_REMINDER = 'reminder';

    public const PRIORITY_URGENT = 'urgent';

    public const PRIORITY_HIGH = 'high';

    public const PRIORITY_NORMAL = 'normal';

    public const PRIORITY_LOW = 'low';

    /** @var array<int, string> */
    public const CATEGORIES = [
        self::CATEGORY_ACTION_NEEDED,
        self::CATEGORY_ADVISORY,
        self::CATEGORY_UPDATE,
        self::CATEGORY_REMINDER,
    ];

    /** Fallback for an event type this build does not know. */
    private const UNKNOWN = ['update', 'normal', null, null];

    /**
     * event_type => [category, priority, primary action id, target type].
     *
     * @var array<string, array{0: string, 1: string, 2: ?string, 3: ?string}>
     */
    private const EVENTS = [
        'follow_up_due' => ['action_needed', 'urgent', 'open_assignment', 'assignment'],
        'field_validation_assigned' => ['action_needed', 'high', 'open_assignment', 'assignment'],
        'details_requested' => ['action_needed', 'high', 'answer_request', 'case'],
        'new_case_submitted' => ['action_needed', 'high', 'review_case', 'case'],
        'field_validation_completed' => ['action_needed', 'high', 'finish_review', 'case'],
        'details_received' => ['action_needed', 'normal', 'read_answer', 'case'],
        'advisory_available' => ['advisory', 'normal', 'read_advisory', 'case'],
        'office_review_completed' => ['update', 'normal', 'view_result', 'case'],
        'field_validation_assignment_changed' => ['update', 'normal', 'open_assignment', 'assignment'],
        'field_validation_assignment_reassigned' => ['update', 'low', null, null],
        'details_request_withdrawn' => ['update', 'low', null, null],
        'weekly_report_reminder' => ['reminder', 'normal', 'open_weekly_report', 'report'],
    ];

    /** @return array{category: string, priority: string} */
    public static function classify(?string $eventType): array
    {
        [$category, $priority] = self::EVENTS[$eventType ?? ''] ?? self::UNKNOWN;

        return ['category' => $category, 'priority' => $priority];
    }

    /** `case:<uuid>` when the item belongs to a case, otherwise `event:<event_type>`. */
    public static function groupKey(?string $eventType, ?string $caseUuid): string
    {
        return $caseUuid !== null && $caseUuid !== ''
            ? 'case:'.$caseUuid
            : 'event:'.($eventType ?? 'unknown');
    }

    /**
     * @param  array<string, mixed>  $data  The stored notification payload.
     * @return array<int, array{id: string, primary: bool, target: array{type: string, uuid: ?string}}>
     */
    public static function actions(array $data): array
    {
        [, , $action, $targetType] = self::EVENTS[$data['event_type'] ?? ''] ?? self::UNKNOWN;
        if ($action === null) {
            return [];
        }

        $uuid = match ($targetType) {
            'assignment' => $data['assignment_uuid'] ?? null,
            'case' => $data['report_uuid'] ?? null,
            default => null,
        };

        return [['id' => $action, 'primary' => true, 'target' => ['type' => $targetType, 'uuid' => $uuid]]];
    }

    /**
     * Only values the item already shows today: reference code, dates, week.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, string>
     */
    public static function params(array $data): array
    {
        $params = [];
        foreach (['reference_code', 'target_visit_date', 'week'] as $key) {
            if (isset($data[$key]) && is_string($data[$key]) && $data[$key] !== '') {
                $params[$key] = $data[$key];
            }
        }

        return $params;
    }
}
