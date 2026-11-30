<?php

namespace App\Actions\Reports;

use App\Models\FieldHarvestOutcome;
use RuntimeException;

/** A write was refused because the harvest already exists or changed; carries the current record. */
final class HarvestOutcomeConflict extends RuntimeException
{
    public const EXISTS = 'HARVEST_EXISTS';

    public const STALE = 'HARVEST_VERSION_MISMATCH';

    public function __construct(
        public readonly FieldHarvestOutcome $outcome,
        public readonly int $sourceSurveyId,
        public readonly string $reason,
        string $message,
    ) {
        parent::__construct($message);
    }
}
