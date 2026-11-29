<?php

namespace App\Support;

/** Shows enough of an email to tell two people apart, never the whole address. */
final class MaskedEmail
{
    public static function mask(?string $email): ?string
    {
        $email = trim((string) $email);
        if ($email === '' || ! str_contains($email, '@')) {
            return null;
        }
        [$local, $domain] = explode('@', $email, 2);

        return mb_substr($local, 0, 1).'***@'.$domain;
    }
}
