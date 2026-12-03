<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Fillable([
    'lineage_root_id',
    'crop_year',
    'version',
    'harvested_tonnes',
    'entered_unit',
    'entered_amount',
    'truckload_t',
    'harvest_date',
    'source',
    'note',
    'plot_units',
    'affected_units',
    'recorded_by',
    'recorded_at',
    'create_request_id',
])]
class FieldHarvestOutcome extends Model
{
    public const SOURCE_WEIGHT_TICKET = 'weight_ticket';

    public const SOURCE_MILL_RECORD = 'mill_record';

    public const SOURCE_FARMER_REPORTED = 'farmer_reported';

    public const SOURCES = [self::SOURCE_WEIGHT_TICKET, self::SOURCE_MILL_RECORD, self::SOURCE_FARMER_REPORTED];

    /** Only these were weighed. A farmer's figure is kept apart and never calibrates the reference yield. */
    public const WEIGHED_SOURCES = [self::SOURCE_WEIGHT_TICKET, self::SOURCE_MILL_RECORD];

    public const UNIT_TONNES = 'tonnes';

    public const UNIT_TRUCKLOADS = 'truckloads';

    public $timestamps = false;

    protected function casts(): array
    {
        return [
            'crop_year' => 'integer',
            'version' => 'integer',
            'harvested_tonnes' => 'float',
            'entered_amount' => 'float',
            'truckload_t' => 'float',
            'harvest_date' => 'immutable_date',
            'plot_units' => 'integer',
            'affected_units' => 'integer',
            'recorded_at' => 'immutable_datetime',
        ];
    }

    /** @return BelongsTo<FieldSurvey, $this> */
    public function lineageRoot(): BelongsTo
    {
        return $this->belongsTo(FieldSurvey::class, 'lineage_root_id');
    }

    /** @return BelongsTo<User, $this> */
    public function recorder(): BelongsTo
    {
        return $this->belongsTo(User::class, 'recorded_by');
    }

    public function isWeighed(): bool
    {
        return in_array($this->source, self::WEIGHED_SOURCES, true);
    }

    /** Tonnes per hectare of the plot as measured when recorded; null when the plot had no usable area. */
    public function tonnesPerHectare(): ?float
    {
        return $this->plot_units === null || $this->plot_units <= 0
            ? null
            : $this->harvested_tonnes / ($this->plot_units / 10000);
    }
}
