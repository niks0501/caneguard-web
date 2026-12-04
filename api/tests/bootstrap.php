<?php

/**
 * PHPUnit bootstrap for phpunit.xml only (phpunit.mysql.xml keeps its own).
 *
 * PHPUnit applies `<env force="true">` to getenv() and $_ENV but never to
 * $_SERVER, and Laravel's env() reads $_SERVER first. A variable exported in the
 * developer's shell (DB_CONNECTION, MAIL_MAILER, ...) would therefore still win
 * over the pinned value. Mirror every forced `<env>` entry of phpunit.xml, the
 * single source of truth, into $_SERVER and $_ENV so the pinned values govern.
 */
require __DIR__.'/../vendor/autoload.php';

$configuration = simplexml_load_file(__DIR__.'/../phpunit.xml');

foreach ($configuration->php->env ?? [] as $variable) {
    if ((string) $variable['force'] !== 'true') {
        continue;
    }

    $name = (string) $variable['name'];
    $value = (string) $variable['value'];

    putenv("{$name}={$value}");
    $_ENV[$name] = $value;
    $_SERVER[$name] = $value;
}
