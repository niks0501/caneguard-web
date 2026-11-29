<?php

namespace App\Notifications;

use App\Models\NotificationPreference;
use App\Models\User;
use Carbon\CarbonImmutable;

/**
 * Effective notification preferences: role defaults with the user's stored
 * differences laid over them. Only differences are stored, so a change to a
 * default reaches everyone who never touched it. In-app delivery is not a
 * preference: it is always on.
 */
final class NotificationPreferences
{
    public const DEFAULT_TIMEZONE = 'Asia/Manila';

    public const DEFAULT_QUIET_START = '21:00';

    public const DEFAULT_QUIET_END = '06:00';

    /** @return array{categories: array<string, array{push: bool}>, quiet_hours: array{enabled: bool, start: string, end: string, timezone: string}} */
    public static function defaults(User $user): array
    {
        // Field reporters and farmers carry the phone app and get the two categories that need them.
        $mobile = in_array($user->role, [User::ROLE_FIELD_REPORTER, User::ROLE_FARMER], true);
        $categories = [];
        foreach (NotificationTaxonomy::CATEGORIES as $category) {
            $categories[$category] = ['push' => $mobile && in_array($category, [
                NotificationTaxonomy::CATEGORY_ACTION_NEEDED,
                NotificationTaxonomy::CATEGORY_ADVISORY,
            ], true)];
        }

        return [
            'categories' => $categories,
            'quiet_hours' => [
                'enabled' => true,
                'start' => self::DEFAULT_QUIET_START,
                'end' => self::DEFAULT_QUIET_END,
                'timezone' => self::DEFAULT_TIMEZONE,
            ],
        ];
    }

    /**
     * The full effective preferences, in the shape the API serves.
     *
     * @return array{categories: array<string, array{in_app: bool, push: bool}>, quiet_hours: array{enabled: bool, start: string, end: string, timezone: string}}
     */
    public static function effective(User $user): array
    {
        $merged = self::merge(self::defaults($user), self::overrides($user));
        foreach ($merged['categories'] as $category => $values) {
            $merged['categories'][$category] = ['in_app' => true, 'push' => (bool) $values['push']];
        }

        return $merged;
    }

    /**
     * Apply a validated partial change and store the result as differences from the defaults.
     *
     * @param  array<string, mixed>  $patch
     */
    public static function update(User $user, array $patch): void
    {
        $overrides = self::overrides($user);
        foreach ($patch['categories'] ?? [] as $category => $values) {
            if (array_key_exists('push', $values)) {
                $overrides['categories'][$category]['push'] = (bool) $values['push'];
            }
        }
        foreach (['enabled', 'start', 'end', 'timezone'] as $key) {
            if (array_key_exists($key, $patch['quiet_hours'] ?? [])) {
                $overrides['quiet_hours'][$key] = $patch['quiet_hours'][$key];
            }
        }

        // Drop anything that now equals the default.
        $defaults = self::defaults($user);
        foreach ($overrides['categories'] ?? [] as $category => $values) {
            if (($values['push'] ?? null) === $defaults['categories'][$category]['push']) {
                unset($overrides['categories'][$category]);
            }
        }
        foreach ($overrides['quiet_hours'] ?? [] as $key => $value) {
            if ($value === $defaults['quiet_hours'][$key]) {
                unset($overrides['quiet_hours'][$key]);
            }
        }
        $overrides = array_filter($overrides, fn ($part): bool => $part !== []);

        if ($overrides === []) {
            NotificationPreference::query()->where('user_id', $user->getKey())->delete();

            return;
        }
        NotificationPreference::query()->updateOrCreate(
            ['user_id' => $user->getKey()],
            ['overrides' => $overrides],
        );
    }

    public static function allowsPush(User $user, string $category): bool
    {
        return (bool) (self::effective($user)['categories'][$category]['push'] ?? false);
    }

    /** The instant quiet hours end when `$now` falls inside them, otherwise null. */
    public static function quietHoursEnd(User $user, CarbonImmutable $now): ?CarbonImmutable
    {
        $quiet = self::effective($user)['quiet_hours'];
        if (! $quiet['enabled'] || $quiet['start'] === $quiet['end']) {
            return null;
        }

        $local = $now->setTimezone($quiet['timezone']);
        $minutes = $local->hour * 60 + $local->minute;
        $start = self::minutes($quiet['start']);
        $end = self::minutes($quiet['end']);
        $inside = $start < $end ? ($minutes >= $start && $minutes < $end) : ($minutes >= $start || $minutes < $end);
        if (! $inside) {
            return null;
        }

        $endAt = $local->setTime(intdiv($end, 60), $end % 60);
        if ($endAt <= $local) {
            $endAt = $endAt->addDay();
        }

        return $endAt->utc();
    }

    /** @return array<string, mixed> */
    private static function overrides(User $user): array
    {
        $stored = NotificationPreference::query()->where('user_id', $user->getKey())->value('overrides');
        $stored = is_string($stored) ? json_decode($stored, true) : $stored;

        return is_array($stored) ? $stored : [];
    }

    /**
     * @param  array<string, mixed>  $defaults
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private static function merge(array $defaults, array $overrides): array
    {
        foreach ($overrides['categories'] ?? [] as $category => $values) {
            if (isset($defaults['categories'][$category]) && is_array($values)) {
                $defaults['categories'][$category] = [...$defaults['categories'][$category], ...$values];
            }
        }
        $defaults['quiet_hours'] = [...$defaults['quiet_hours'], ...($overrides['quiet_hours'] ?? [])];

        return $defaults;
    }

    private static function minutes(string $time): int
    {
        [$h, $m] = array_map('intval', explode(':', $time));

        return $h * 60 + $m;
    }
}
