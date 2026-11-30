<?php

namespace Tests\Unit;

use App\Support\Cane\CaneReferenceSet;
use App\Support\Cane\EstimateCaneValue;
use PHPUnit\Framework\TestCase;

class EstimateCaneValueTest extends TestCase
{
    private function set(array $over = []): CaneReferenceSet
    {
        $row = fn (float $value, ?float $high = null) => ['value' => $value, 'value_high' => $high, 'unit' => 'x', 'source_kind' => 'office_record', 'citation' => 'synthetic', 'source_url' => null, 'source_year' => 2026, 'location' => null, 'sample_note' => null];
        $rows = [
            CaneReferenceSet::KEY_YIELD => $row(40),
            CaneReferenceSet::KEY_TRUCKLOAD => $row(12),
            CaneReferenceSet::KEY_PAYMENT => $row(32000, 40000),
            ...$over,
        ];

        return new CaneReferenceSet(1, null, $rows);
    }

    public function test_ac_c1_golden_case(): void
    {
        $r = (new EstimateCaneValue)->handle(12000, 2500, $this->set());
        $this->assertSame('estimated', $r['estimated_yield']['status']);
        $this->assertEqualsWithDelta(1.2, $r['estimated_yield']['plot_hectares'], 1e-9);
        $this->assertEqualsWithDelta(48.0, $r['estimated_yield']['tonnes'], 1e-9);
        $this->assertEqualsWithDelta(4.0, $r['estimated_yield']['truckloads'], 1e-9);
        $this->assertEqualsWithDelta(10.0, $r['exposure']['tonnes'], 1e-9);
        $this->assertEqualsWithDelta(26666.67, $r['exposure']['php_low'], 0.005);
        $this->assertEqualsWithDelta(33333.33, $r['exposure']['php_high'], 0.005);
    }

    public function test_ac_c2_a_forty_square_metre_patch_is_never_zero(): void
    {
        $r = (new EstimateCaneValue)->handle(5000, 40, $this->set());
        $this->assertEqualsWithDelta(0.16, $r['exposure']['tonnes'], 1e-9);
        $this->assertEqualsWithDelta(426.67, $r['exposure']['php_low'], 0.005);
        $this->assertEqualsWithDelta(533.33, $r['exposure']['php_high'], 0.005);
        $this->assertGreaterThan(0, $r['exposure']['php_low']);
    }

    public function test_ac_c3_unmeasured_affected_area_is_not_estimated_and_never_zero(): void
    {
        $r = (new EstimateCaneValue)->handle(12000, null, $this->set());
        $this->assertSame('not_estimated', $r['exposure']['status']);
        $this->assertSame('affected_not_measured', $r['exposure']['reason']);
        $this->assertNull($r['exposure']['php_low']);
        $this->assertSame('estimated', $r['estimated_yield']['status']);
    }

    public function test_ac_c4_measured_zero_is_an_estimated_zero(): void
    {
        $r = (new EstimateCaneValue)->handle(12000, 0, $this->set());
        $this->assertSame('estimated', $r['exposure']['status']);
        $this->assertSame(0.0, $r['exposure']['affected_hectares']);
        $this->assertEquals(0, $r['exposure']['tonnes']);
        $this->assertEquals(0, $r['exposure']['php_low']);
        $this->assertEquals(0, $r['exposure']['php_high']);
    }

    public function test_an_unmeasured_plot_still_lets_exposure_be_estimated(): void
    {
        $r = (new EstimateCaneValue)->handle(null, 2500, $this->set());
        $this->assertSame('plot_not_measured', $r['estimated_yield']['reason']);
        $this->assertSame('estimated', $r['exposure']['status']);
        $this->assertEqualsWithDelta(10.0, $r['exposure']['tonnes'], 1e-9);
    }

    public function test_affected_area_above_the_plot_is_clamped_to_the_plot(): void
    {
        $r = (new EstimateCaneValue)->handle(1000, 5000, $this->set());
        $this->assertEqualsWithDelta(0.1, $r['exposure']['affected_hectares'], 1e-9);
    }

    public function test_ac_c10_a_missing_or_inverted_reference_makes_every_part_reference_incomplete(): void
    {
        $missing = (new EstimateCaneValue)->handle(12000, 2500, new CaneReferenceSet(0, null, []));
        $this->assertSame('reference_incomplete', $missing['estimated_yield']['reason']);
        $this->assertSame('reference_incomplete', $missing['exposure']['reason']);
        $this->assertSame(CaneReferenceSet::REQUIRED_FOR_ESTIMATE, $missing['missing_keys']);

        $inverted = $this->set([CaneReferenceSet::KEY_PAYMENT => ['value' => 40000.0, 'value_high' => 32000.0] + $this->set()->rows[CaneReferenceSet::KEY_PAYMENT]]);
        $r = (new EstimateCaneValue)->handle(12000, 2500, $inverted);
        $this->assertSame('reference_incomplete', $r['exposure']['reason']);
        $this->assertSame([CaneReferenceSet::KEY_PAYMENT], $r['missing_keys']);
    }

    public function test_ac_c7_summed_units_times_rate_match_the_sum_of_parts_within_a_centavo(): void
    {
        $set = $this->set();
        $parts = [3333, 4001, 777, 12345];
        $each = array_sum(array_map(fn ($u) => (new EstimateCaneValue)->handle(null, $u, $set)['exposure']['php_low'], $parts));
        $whole = (new EstimateCaneValue)->handle(null, array_sum($parts), $set)['exposure']['php_low'];
        $this->assertEqualsWithDelta($whole, $each, 0.01);
        $this->assertEqualsWithDelta(array_sum($parts) / 10000 * 40 * 32000 / 12, $whole, 0.01);
    }
}
