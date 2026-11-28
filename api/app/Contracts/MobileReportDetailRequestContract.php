<?php

namespace App\Contracts;

use JsonException;
use RuntimeException;
use UnexpectedValueException;

final class MobileReportDetailRequestContract
{
    private const CONTRACT_PATH = '../docs/contracts/mobile-report-detail-request-v1.json';

    /**
     * @var array<string, mixed>|null
     */
    private static ?array $definition = null;

    /**
     * @return array<string, mixed>
     *
     * @throws JsonException
     */
    public static function definition(): array
    {
        if (self::$definition !== null) {
            return self::$definition;
        }

        $path = base_path(self::CONTRACT_PATH);
        $contents = file_get_contents($path);
        if ($contents === false) {
            throw new RuntimeException(
                "The mobile detail request contract could not be read from {$path}.",
            );
        }

        $definition = json_decode($contents, true, 512, JSON_THROW_ON_ERROR);
        if (! is_array($definition)) {
            throw new UnexpectedValueException(
                'The mobile detail request contract must decode to an object.',
            );
        }

        self::assertDefinition($definition);

        return self::$definition = $definition;
    }

    /**
     * The report columns an office reviewer may ask for.
     *
     * @return array<int, string>
     */
    public static function requestableFields(): array
    {
        return self::definition()['requestable_fields'];
    }

    public static function valueMaxLength(): int
    {
        return self::definition()['fields']['answers']['entry']['one_of'][0]['value']['max_length'];
    }

    /**
     * @return array<string, array<int, string>>
     */
    public static function rules(): array
    {
        $rules = [
            'client_uuid' => ['required', 'uuid'],
            'answers' => ['required', 'array:'.implode(',', self::requestableFields())],
        ];
        foreach (self::requestableFields() as $field) {
            // An entry carries a value or unknown: true, never both and never neither.
            $rules["answers.{$field}"] = ['sometimes', 'array:value,unknown'];
            $rules["answers.{$field}.value"] = [
                "exclude_without:answers.{$field}",
                "required_without:answers.{$field}.unknown",
                "prohibits:answers.{$field}.unknown",
                'string',
                'max:'.self::valueMaxLength(),
            ];
            $rules["answers.{$field}.unknown"] = ['sometimes', 'boolean', 'accepted'];
        }

        return $rules;
    }

    /**
     * @param  array<string, mixed>  $definition
     */
    private static function assertDefinition(array $definition): void
    {
        foreach (['artifact_format', 'contract', 'version', 'wire', 'authentication', 'requestable_fields', 'fields', 'response', 'versioning'] as $key) {
            if (! array_key_exists($key, $definition)) {
                throw new UnexpectedValueException(
                    "The mobile detail request contract is missing {$key}.",
                );
            }
        }

        if ($definition['artifact_format'] !== 'caneguard-json-contract'
            || $definition['contract'] !== 'mobile-report-detail-request-v1'
            || $definition['version'] !== 1) {
            throw new UnexpectedValueException(
                'The API only supports mobile-report-detail-request-v1.',
            );
        }

        if (($definition['wire']['method'] ?? null) !== 'POST'
            || ($definition['wire']['path'] ?? null) !== '/api/v1/mobile/reports/{report_uuid}/detail-requests/{uuid}/response') {
            throw new UnexpectedValueException(
                'The mobile detail request contract wire declaration is invalid.',
            );
        }

        if (! is_array($definition['requestable_fields']) || $definition['requestable_fields'] === []) {
            throw new UnexpectedValueException(
                'The mobile detail request contract must declare requestable fields.',
            );
        }

        if (! is_int($definition['fields']['answers']['entry']['one_of'][0]['value']['max_length'] ?? null)) {
            throw new UnexpectedValueException(
                'The mobile detail request contract must bound the answer value.',
            );
        }
    }
}
