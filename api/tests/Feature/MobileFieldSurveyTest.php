<?php

namespace Tests\Feature;

use App\Models\District;
use App\Models\DistrictMembership;
use App\Models\FieldSurvey;
use App\Models\User;
use App\Rules\MeasurementProvenance;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class MobileFieldSurveyTest extends TestCase
{
    use RefreshDatabase;

    private const ENDPOINT = '/api/v1/mobile/field-surveys';

    public function test_real_mobile_login_stores_geometry_measurements_and_server_owned_attribution(): void
    {
        $district = $this->pilotDistrict();
        $inspector = User::factory()->inDistrict($district)->create(['password' => 'A surveyed boundary passphrase']);
        $token = $this->postJson('/api/v1/mobile/auth/login', [
            'email' => $inspector->email,
            'password' => 'A surveyed boundary passphrase',
            'device_name' => 'Pilot phone',
        ])->assertOk()->json('token');
        $payload = $this->payload() + ['inspector_id' => 999, 'district_id' => 999, 'status' => 'rejected'];
        $receipt = $this->withToken($token)->postJson(self::ENDPOINT, $payload)->assertCreated();
        $survey = FieldSurvey::query()->sole();
        $receipt->assertExactJson(['id' => (string) $survey->id, 'status' => 'kept']);
        $this->assertIsString($receipt->json('id'));
        $this->assertSame($payload['polygon'], $survey->polygon);
        $this->assertSame($payload['area_sqm'], $survey->area_sqm);
        $this->assertSame('2026-10-04T02:30:12.123456Z', $survey->captured_at->toISOString());
        $this->assertSame($inspector->id, $survey->inspector_id);
        $this->assertSame($district->id, $survey->district_id);
        $this->assertDatabaseCount('reports', 0);
        Auth::forgetGuards();
        $reviewer = User::factory()->inDistrict($district)->reviewer()->create();
        $this->withoutToken()->actingAs($reviewer, 'web');
        $this->getJson('/api/v1/reports/map')->assertOk()->assertJsonCount(0, 'features')
            ->assertJsonPath('metadata.total_count', 0);
        $this->getJson('/api/v1/reports/field-validation-queue')->assertOk()->assertJsonPath('data.count', 0);
    }

    public function test_closed_rings_accept_numeric_equivalence_precise_points_and_holes(): void
    {
        $this->loginInspector();
        $payload = $this->payload();
        $payload['polygon']['coordinates'] = [
            [[0, 0], [0.000000000000001, 0], [0, 0.000000000000001], [0.0, -0.0]],
            [[122.95, 10.7], [122.95001, 10.7], [122.95, 10.70001], [122.95, 10.7]],
        ];
        $this->postJson(self::ENDPOINT, $payload)->assertCreated();
        $this->assertEquals($payload['polygon'], FieldSurvey::query()->sole()->polygon);
    }

    public function test_valid_replay_keeps_original_record_and_never_updates_measurement_or_shape(): void
    {
        $this->loginInspector();
        $payload = $this->payload();
        $id = $this->postJson(self::ENDPOINT, $payload)->assertCreated()->json('id');
        $before = FieldSurvey::findOrFail($id)->getRawOriginal();
        $payload['client_uuid'] = strtoupper($payload['client_uuid']);
        $payload['area_sqm'] = 99;
        $payload['captured_at'] = '2026-10-05T12:00:00Z';
        $payload['polygon']['coordinates'][0][1][0] += 0.001;
        $payload['affected_area_polygons'] = [$this->affectedPolygon()];
        $payload['affected_area_sqm'] = 12.5;
        $payload['measurement_provenance'] = ['method' => 'replayed'];
        $this->postJson(self::ENDPOINT, $payload)->assertOk()
            ->assertJson(['id' => $id, 'status' => 'kept', 'replayed' => true])
            ->assertJsonMissingPath('polygon');
        $this->assertDatabaseCount('field_surveys', 1);
        $this->assertSame($before, FieldSurvey::findOrFail($id)->getRawOriginal());
    }

    public function test_affected_area_surveys_persist_polygons_measured_area_and_waypoint_evidence(): void
    {
        $this->loginInspector();
        $payload = $this->payload();
        $payload['area_sqm'] = 29160.0; // the plot the provenance below describes
        $payload['affected_area_polygons'] = [
            $this->affectedPolygon(),
            ['type' => 'Polygon', 'coordinates' => [[
                [122.9503, 10.7003], [122.9505, 10.7003], [122.9503, 10.7005], [122.9503, 10.7003],
            ]]],
        ];
        $payload['affected_area_sqm'] = 6986.25;
        $payload['measurement_provenance'] = [
            'method' => 'wgs84-ellipsoid-geodesic',
            'plot_area_sqm' => 29160.0,
            'affected_area_sqm' => 6986.25,
            'source_polygon_count' => 2,
            'overlap_removed' => true,
            'containment_tolerance_m' => 12.5,
            'affected_area_waypoint_provenance' => [
                [[
                    'latitude' => 10.7,
                    'longitude' => 122.95,
                    'source' => 'gps',
                    'accuracy_meters' => 4.5,
                    'captured_at' => '2026-10-04T10:30:10.123456+08:00',
                ]],
                [[
                    'latitude' => 10.7003,
                    'longitude' => 122.9503,
                    'source' => 'map',
                    'accuracy_meters' => null,
                    'captured_at' => '2026-10-04T10:30:11',
                ]],
            ],
        ];
        $payload['affected_area_waypoints'] = [
            [[
                'latitude' => 10.700078,
                'longitude' => 122.950193,
                'source' => 'gps',
                'accuracy_meters' => 4.5,
                'captured_at' => '2026-10-04T10:30:10.123456+08:00',
                'reading' => 'walked',
            ]],
            [[
                'latitude' => 10.7003,
                'longitude' => 122.9503,
                'source' => 'map',
                'accuracy_meters' => null,
                'captured_at' => '2026-10-04T10:30:11',
            ]],
        ];

        $receipt = $this->postJson(self::ENDPOINT, $payload)->assertCreated();
        $survey = FieldSurvey::query()->sole();
        $receipt->assertExactJson(['id' => (string) $survey->id, 'status' => 'kept']);
        $this->assertEquals($payload['affected_area_polygons'], $survey->affected_area_polygons);
        $this->assertSame('6986.2500', $survey->affected_area_sqm);
        $this->assertEquals($payload['measurement_provenance'], $survey->measurement_provenance);
        $this->assertEquals($payload['affected_area_waypoints'], $survey->affected_area_waypoints);
        $fresh = $survey->fresh();
        $this->assertEquals($payload['affected_area_polygons'], $fresh->affected_area_polygons);
        $this->assertSame('6986.2500', $fresh->affected_area_sqm);
        $this->assertEquals($payload['measurement_provenance'], $fresh->measurement_provenance);
        $this->assertEquals($payload['affected_area_waypoints'], $fresh->affected_area_waypoints);
    }

    public function test_legacy_payload_without_affected_area_evidence_stores_nulls(): void
    {
        $this->loginInspector();
        $this->postJson(self::ENDPOINT, $this->payload())->assertCreated();
        $survey = FieldSurvey::query()->sole();
        $this->assertNull($survey->affected_area_polygons);
        $this->assertNull($survey->affected_area_sqm);
        $this->assertNull($survey->measurement_provenance);
        $this->assertNull($survey->affected_area_waypoints);
    }

    public function test_affected_area_sqm_accepts_the_largest_figure_the_column_stores(): void
    {
        $this->loginInspector();
        $payload = $this->payload();
        $payload['area_sqm'] = 9999999999999998.0;
        $payload['affected_area_sqm'] = 9999999999999998.0;
        $this->postJson(self::ENDPOINT, $payload)->assertCreated();
        $this->assertSame('9999999999999998.0000', FieldSurvey::query()->sole()->affected_area_sqm);
    }

    public function test_affected_area_polygons_share_one_position_budget(): void
    {
        $this->loginInspector();
        $payload = $this->payload();
        $payload['affected_area_polygons'] = [$this->largeAffectedPolygon(), $this->largeAffectedPolygon(0.001)];
        $payload['affected_area_sqm'] = 100.0;
        $this->postJson(self::ENDPOINT, $payload)->assertUnprocessable()
            ->assertJsonValidationErrors('affected_area_polygons');
        $this->assertDatabaseCount('field_surveys', 0);
    }

    public function test_waypoint_budget_is_reachable_inside_the_byte_cap_at_gps_precision(): void
    {
        $this->loginInspector();
        $waypoint = [
            'latitude' => 10.700078,
            'longitude' => 122.950193,
            'source' => 'gps',
            'accuracy_meters' => 12.3456,
            'captured_at' => '2026-10-04T10:30:10.123456+08:00',
        ];
        $provenance = [
            'method' => 'wgs84-ellipsoid-geodesic',
            'plot_area_sqm' => 29160,
            'affected_area_sqm' => 4860.5,
            'source_polygon_count' => 1,
            'overlap_removed' => false,
        ];
        $payload = $this->payload();
        $payload['measurement_provenance'] = $provenance + [
            'affected_area_waypoint_provenance' => [array_fill(0, MeasurementProvenance::MAX_WAYPOINTS, $waypoint)],
        ];
        $payload['affected_area_waypoints'] = [array_fill(0, MeasurementProvenance::MAX_WAYPOINTS, $waypoint)];

        $this->postJson(self::ENDPOINT, $payload)->assertCreated();
        $survey = FieldSurvey::query()->sole();
        $this->assertCount(
            MeasurementProvenance::MAX_WAYPOINTS,
            $survey->measurement_provenance['affected_area_waypoint_provenance'][0],
        );
        $this->assertCount(MeasurementProvenance::MAX_WAYPOINTS, $survey->affected_area_waypoints[0]);

        $payload['client_uuid'] = (string) Str::uuid();
        $payload['affected_area_waypoints'] = null;
        $payload['measurement_provenance']['affected_area_waypoint_provenance'] = [
            array_fill(0, MeasurementProvenance::MAX_WAYPOINTS + 1, $waypoint),
        ];
        $this->postJson(self::ENDPOINT, $payload)->assertUnprocessable()
            ->assertJsonValidationErrors('measurement_provenance');

        $payload['client_uuid'] = (string) Str::uuid();
        $payload['measurement_provenance'] = $provenance;
        $payload['affected_area_waypoints'] = [array_fill(0, MeasurementProvenance::MAX_WAYPOINTS + 1, $waypoint)];
        $this->postJson(self::ENDPOINT, $payload)->assertUnprocessable()
            ->assertJsonValidationErrors('affected_area_waypoints');

        $this->assertDatabaseCount('field_surveys', 1);
    }

    #[DataProvider('invalidAffectedAreaEvidence')]
    public function test_invalid_affected_area_evidence_is_rejected_per_field(string $field, mixed $value, string $errorKey): void
    {
        $this->loginInspector();
        $payload = $this->payload();
        $payload[$field] = $value;
        $this->postJson(self::ENDPOINT, $payload)->assertUnprocessable()->assertJsonValidationErrors($errorKey);
        $this->assertDatabaseCount('field_surveys', 0);
    }

    public static function invalidAffectedAreaEvidence(): array
    {
        $polygon = ['type' => 'Polygon', 'coordinates' => [[
            [122.95, 10.7], [122.9502, 10.7], [122.95, 10.7002], [122.95, 10.7],
        ]]];
        $waypoint = [
            'source' => 'gps',
            'accuracy_meters' => 3.5,
            'captured_at' => '2026-10-04T10:30:11Z',
        ];

        return [
            ['affected_area_polygons', 'not-a-list', 'affected_area_polygons'],
            ['affected_area_polygons', ['shape' => $polygon], 'affected_area_polygons'],
            ['affected_area_polygons', [$polygon, ['type' => 'Polygon', 'coordinates' => [[[0, 0], [1, 0], [0, 1]]]]], 'affected_area_polygons.1'],
            ['affected_area_polygons', array_fill(0, 101, $polygon), 'affected_area_polygons'],
            ['affected_area_polygons', [['type' => 'MultiPolygon', 'coordinates' => []]], 'affected_area_polygons.0'],
            ['affected_area_sqm', -1, 'affected_area_sqm'],
            ['affected_area_sqm', 1.0E16, 'affected_area_sqm'],
            ['affected_area_sqm', '12.5', 'affected_area_sqm'],
            ['affected_area_sqm', true, 'affected_area_sqm'],
            ['affected_area_sqm', [], 'affected_area_sqm'],
            ['measurement_provenance', 'provenance', 'measurement_provenance'],
            ['measurement_provenance', [['method' => 'wgs84-ellipsoid-geodesic']], 'measurement_provenance'],
            ['measurement_provenance', ['affected_area_waypoint_provenance' => [['not-a-waypoint']]], 'measurement_provenance'],
            ['measurement_provenance', ['affected_area_waypoint_provenance' => [[array_replace($waypoint, ['source' => 'satellite'])]]], 'measurement_provenance'],
            ['measurement_provenance', ['affected_area_waypoint_provenance' => [[array_replace($waypoint, ['accuracy_meters' => -1])]]], 'measurement_provenance'],
            ['measurement_provenance', ['affected_area_waypoint_provenance' => [[array_diff_key($waypoint, ['accuracy_meters' => true])]]], 'measurement_provenance'],
            ['measurement_provenance', ['affected_area_waypoint_provenance' => [[array_replace($waypoint, ['captured_at' => '2026-10-04 10:30:11'])]]], 'measurement_provenance'],
            ['measurement_provenance', ['affected_area_waypoint_provenance' => [[array_replace($waypoint, ['captured_at' => '2026-02-30T10:30:11Z'])]]], 'measurement_provenance'],
            ['measurement_provenance', ['affected_area_waypoint_provenance' => [[array_replace($waypoint, ['captured_at' => '2026-13-45T10:30:11+08:00'])]]], 'measurement_provenance'],
            ['measurement_provenance', ['affected_area_waypoint_provenance' => [[array_replace($waypoint, ['captured_at' => '2026-10-04T99:99:99Z'])]]], 'measurement_provenance'],
            ['measurement_provenance', ['note' => str_repeat('a', 262145)], 'measurement_provenance'],
            ['affected_area_waypoints', 'not-a-list', 'affected_area_waypoints'],
            ['affected_area_waypoints', ['shape' => $waypoint], 'affected_area_waypoints'],
            ['affected_area_waypoints', [$waypoint], 'affected_area_waypoints'],
            ['affected_area_waypoints', [['not-a-waypoint']], 'affected_area_waypoints'],
            ['affected_area_waypoints', [[array_replace($waypoint, ['source' => 'satellite'])]], 'affected_area_waypoints'],
            ['affected_area_waypoints', [[array_replace($waypoint, ['accuracy_meters' => -1])]], 'affected_area_waypoints'],
            ['affected_area_waypoints', [[array_diff_key($waypoint, ['accuracy_meters' => true])]], 'affected_area_waypoints'],
            ['affected_area_waypoints', [[array_replace($waypoint, ['captured_at' => '2026-10-04 10:30:11'])]], 'affected_area_waypoints'],
            ['affected_area_waypoints', [[array_replace($waypoint, ['captured_at' => '2026-02-30T10:30:11Z'])]], 'affected_area_waypoints'],
            ['affected_area_waypoints', [[array_replace($waypoint, ['captured_at' => '2026-13-45T10:30:11+08:00'])]], 'affected_area_waypoints'],
            ['affected_area_waypoints', [[array_replace($waypoint, ['captured_at' => '2026-10-04T99:99:99Z'])]], 'affected_area_waypoints'],
            ['affected_area_waypoints', array_fill(0, 101, [$waypoint]), 'affected_area_waypoints'],
        ];
    }

    public function test_affected_area_migration_keeps_measured_evidence_on_rollback(): void
    {
        $this->loginInspector();
        $payload = $this->payload() + ['affected_area_sqm' => 12.5];
        $this->postJson(self::ENDPOINT, $payload)->assertCreated();
        $before = FieldSurvey::query()->sole()->getRawOriginal();

        $migration = require database_path('migrations/2026_11_01_000000_add_affected_area_fields_to_field_surveys_table.php');
        $migration->down();
        $migration->up();

        $this->assertTrue(Schema::hasColumn('field_surveys', 'affected_area_polygons'));
        $this->assertTrue(Schema::hasColumn('field_surveys', 'affected_area_sqm'));
        $this->assertTrue(Schema::hasColumn('field_surveys', 'measurement_provenance'));
        $this->assertTrue(Schema::hasColumn('field_surveys', 'affected_area_waypoints'));
        $this->assertSame($before, FieldSurvey::query()->sole()->getRawOriginal());
    }

    public function test_not_measured_pairs_with_a_null_area_and_measured_zero_is_kept_only_when_explicit(): void
    {
        $this->loginInspector();

        $unmeasured = $this->payload() + ['affected_area_measurement' => 'not_measured', 'affected_area_sqm' => null];
        $this->postJson(self::ENDPOINT, $unmeasured)->assertCreated();
        $confirmedZero = $this->payload() + [
            'affected_area_polygons' => [],
            'affected_area_sqm' => 0,
            'affected_area_measurement' => 'measured',
        ];
        $this->postJson(self::ENDPOINT, $confirmedZero)->assertCreated();

        $stored = FieldSurvey::query()->orderBy('id')->get();
        $this->assertSame('not_measured', $stored[0]->affected_area_measurement);
        $this->assertNull($stored[0]->affected_area_sqm);
        $this->assertSame('measured', $stored[1]->affected_area_measurement);
        $this->assertSame('0.0000', $stored[1]->affected_area_sqm);
    }

    public function test_affected_area_measurement_must_pair_with_its_value(): void
    {
        $this->loginInspector();

        $this->postJson(self::ENDPOINT, $this->payload() + ['affected_area_measurement' => 'not_measured', 'affected_area_sqm' => 0])
            ->assertUnprocessable()->assertJsonValidationErrors('affected_area_measurement');
        $this->postJson(self::ENDPOINT, $this->payload() + ['affected_area_measurement' => 'not_measured', 'affected_area_sqm' => 12.5])
            ->assertUnprocessable()->assertJsonValidationErrors('affected_area_measurement');
        $this->postJson(self::ENDPOINT, $this->payload() + ['affected_area_measurement' => 'measured', 'affected_area_sqm' => null])
            ->assertUnprocessable()->assertJsonValidationErrors('affected_area_measurement');
        $this->postJson(self::ENDPOINT, $this->payload() + ['affected_area_measurement' => 'bogus', 'affected_area_sqm' => 12.5])
            ->assertUnprocessable()->assertJsonValidationErrors('affected_area_measurement');
        $this->postJson(self::ENDPOINT, $this->payload() + ['affected_area_measurement' => 'measured', 'affected_area_sqm' => -1])
            ->assertUnprocessable()->assertJsonValidationErrors('affected_area_sqm');
        $this->assertDatabaseCount('field_surveys', 0);
    }

    public function test_affected_area_cannot_exceed_the_plot_beyond_one_percent(): void
    {
        $this->loginInspector();
        $payload = $this->payload(); // 6075.123 sqm plot

        $this->postJson(self::ENDPOINT, $payload + ['affected_area_sqm' => 6075.123 * 1.011])
            ->assertUnprocessable()->assertJsonValidationErrors('affected_area_sqm');
        $this->assertDatabaseCount('field_surveys', 0);

        $this->postJson(self::ENDPOINT, $payload + ['affected_area_sqm' => 6075.123 * 1.009])->assertCreated();
        $this->postJson(self::ENDPOINT, ['client_uuid' => (string) Str::uuid()] + $payload + ['affected_area_sqm' => 6075.123])
            ->assertCreated();
        $this->assertDatabaseCount('field_surveys', 2);
    }

    public function test_a_forty_square_metre_patch_is_stored_exactly(): void
    {
        $this->loginInspector();
        $this->postJson(self::ENDPOINT, $this->payload() + ['affected_area_sqm' => 40])->assertCreated();

        $survey = FieldSurvey::query()->sole();
        $this->assertSame('40.0000', $survey->affected_area_sqm);
        $this->assertSame('measured', $survey->affected_area_measurement);
    }

    public function test_legacy_empty_polygons_with_a_forced_zero_normalize_to_not_measured(): void
    {
        $this->loginInspector();

        // What an older phone sent for a plot-only survey: [] and a forced 0, no enum.
        $this->postJson(self::ENDPOINT, $this->payload() + ['affected_area_polygons' => [], 'affected_area_sqm' => 0])
            ->assertCreated();
        $this->postJson(self::ENDPOINT, $this->payload() + ['affected_area_sqm' => 0])->assertCreated();
        // A legacy payload with polygons and an area keeps meaning measured.
        $this->postJson(self::ENDPOINT, $this->payload() + [
            'affected_area_polygons' => [$this->affectedPolygon()],
            'affected_area_sqm' => 1200.5,
        ])->assertCreated();
        // A plot-only payload with no evidence at all is not measured either.
        $this->postJson(self::ENDPOINT, $this->payload())->assertCreated();

        $surveys = FieldSurvey::query()->orderBy('id')->get();
        foreach ([0, 1, 3] as $index) {
            $this->assertSame('not_measured', $surveys[$index]->affected_area_measurement);
            $this->assertNull($surveys[$index]->affected_area_sqm);
        }
        $this->assertSame('measured', $surveys[2]->affected_area_measurement);
        $this->assertSame('1200.5000', $surveys[2]->affected_area_sqm);
    }

    public function test_the_measurement_migration_is_reversible_and_leaves_existing_surveys_untouched(): void
    {
        $this->loginInspector();
        $this->postJson(self::ENDPOINT, $this->payload() + ['affected_area_sqm' => 12.5])->assertCreated();
        $before = FieldSurvey::query()->sole()->getAttributes();
        unset($before['affected_area_measurement']);

        $migration = require database_path('migrations/2026_11_29_000100_add_affected_area_measurement_to_field_surveys_table.php');
        $migration->down();
        $this->assertFalse(Schema::hasColumn('field_surveys', 'affected_area_measurement'));
        $migration->up();
        $this->assertTrue(Schema::hasColumn('field_surveys', 'affected_area_measurement'));

        $after = FieldSurvey::query()->sole();
        $this->assertNull($after->getRawOriginal('affected_area_measurement'));
        $this->assertSame('measured', $after->affectedAreaMeasurement()); // legacy fallback: a figure with no flag
        $attributes = $after->getAttributes();
        unset($attributes['affected_area_measurement']);
        $this->assertSame($before, $attributes);
    }

    public function test_replay_is_owner_bound_and_does_not_disclose_another_inspectors_receipt(): void
    {
        $this->loginInspector();
        $payload = $this->payload();
        $this->postJson(self::ENDPOINT, $payload)->assertCreated();
        $this->loginInspector();
        $this->postJson(self::ENDPOINT, $payload)->assertUnprocessable()
            ->assertJsonValidationErrors('client_uuid')->assertJsonMissingPath('id');
        $this->assertDatabaseCount('field_surveys', 1);
    }

    public function test_unauthenticated_invalid_expired_and_revoked_tokens_cannot_ingest(): void
    {
        $payload = $this->payload();
        $this->postJson(self::ENDPOINT, $payload)->assertUnauthorized();
        $this->withToken('not-a-real-login')->postJson(self::ENDPOINT, $payload)->assertUnauthorized();
        $inspector = User::factory()->inDistrict($this->pilotDistrict())->create();
        foreach (['expired', 'revoked', 'indefinite', 'overlong', 'aged'] as $kind) {
            $token = $inspector->createToken('survey-'.$kind, ['report:submit']);
            match ($kind) {
                'expired' => $token->accessToken->forceFill(['expires_at' => now()->subSecond()])->save(),
                'revoked' => $token->accessToken->delete(),
                'indefinite' => $token->accessToken->forceFill(['expires_at' => null])->save(),
                'overlong' => $token->accessToken->forceFill(['expires_at' => now()->addDays(31)])->save(),
                'aged' => $token->accessToken->forceFill(['created_at' => now()->subDays(31)])->save(),
            };
            Auth::forgetGuards();
            $this->withToken($token->plainTextToken)->postJson(self::ENDPOINT, $payload)->assertUnauthorized();
        }
        $this->assertDatabaseCount('field_surveys', 0);
    }

    #[DataProvider('forbiddenRoles')]
    public function test_non_inspector_roles_have_no_wildcard_or_cookie_bypass(string $role): void
    {
        $user = User::factory()->inDistrict($this->pilotDistrict())->create(['role' => $role]);
        $this->withToken($user->createToken('forged-survey-wildcard', ['*'])->plainTextToken)
            ->postJson(self::ENDPOINT, $this->payload())->assertForbidden();
        $this->withoutToken();
        Auth::forgetGuards();
        $this->actingAs($user, 'web')->postJson(self::ENDPOINT, $this->payload())->assertForbidden();
        $this->assertDatabaseCount('field_surveys', 0);
    }

    public static function forbiddenRoles(): array
    {
        return [['farmer'], ['reviewer'], ['admin'], ['disabled'], ['expert']];
    }

    public function test_unverified_unassigned_foreign_and_revoked_memberships_are_denied(): void
    {
        $district = $this->pilotDistrict();
        $foreign = District::query()->create(['code' => 'foreign', 'name' => 'Foreign']);
        $revoked = User::factory()->inDistrict($district)->create();
        DistrictMembership::query()->where('user_id', $revoked->id)->firstOrFail()->update(['revoked_at' => now()]);
        foreach ([
            User::factory()->unverified()->inDistrict($district)->create(),
            User::factory()->create(),
            User::factory()->inDistrict($foreign)->create(),
            $revoked,
        ] as $user) {
            Auth::forgetGuards();
            $this->withToken($user->createToken('survey-wildcard', ['*'])->plainTextToken)
                ->postJson(self::ENDPOINT, $this->payload())->assertForbidden();
        }
        $this->assertDatabaseCount('field_surveys', 0);
    }

    public function test_pilot_configuration_and_token_ability_are_fail_closed(): void
    {
        $this->loginInspector(['report:status']);
        $this->postJson(self::ENDPOINT, $this->payload())->assertForbidden();
        $this->loginInspector();
        foreach (['', 'unknown-district'] as $code) {
            config(['caneguard.pilot_district_code' => $code]);
            $this->postJson(self::ENDPOINT, $this->payload())->assertForbidden();
        }
        $this->assertDatabaseCount('field_surveys', 0);
    }

    public function test_outside_district_is_a_field_error_on_first_send_and_a_receipt_on_replay(): void
    {
        $this->loginInspector();
        $payload = $this->payload();
        $payload['district_code'] = 'foreign';
        $this->postJson(self::ENDPOINT, $payload)->assertUnprocessable()
            ->assertJsonPath('code', 'VALIDATION_ERROR')
            ->assertJsonPath('errors.district_code.0', 'The district code must match the configured pilot district.');
        $this->assertDatabaseCount('field_surveys', 0);

        $payload['district_code'] = 'test-pilot';
        $this->postJson(self::ENDPOINT, $payload)->assertCreated();
        $payload['district_code'] = 'foreign';
        $this->postJson(self::ENDPOINT, $payload)->assertOk()->assertJsonPath('replayed', true);
        $this->assertDatabaseCount('field_surveys', 1);
    }

    public function test_migration_rollback_and_reapplication_preserve_the_walked_boundary(): void
    {
        $this->loginInspector();
        $this->postJson(self::ENDPOINT, $this->payload())->assertCreated();
        $before = FieldSurvey::query()->sole()->getRawOriginal();
        $migration = require database_path('migrations/2026_10_05_000000_create_field_surveys_table.php');
        $migration->down();
        $migration->up();
        $this->assertSame($before, FieldSurvey::query()->sole()->getRawOriginal());
    }

    public function test_required_fields_all_have_displayable_validation_errors(): void
    {
        $this->loginInspector();
        $this->postJson(self::ENDPOINT, [])->assertUnprocessable()->assertJsonValidationErrors([
            'client_uuid', 'polygon', 'area_sqm', 'captured_at', 'district_code',
        ]);
        $this->assertDatabaseCount('field_surveys', 0);
    }

    #[DataProvider('invalidFields')]
    public function test_invalid_metadata_is_rejected_per_field(string $field, mixed $value): void
    {
        $this->loginInspector();
        $payload = $this->payload();
        $payload[$field] = $value;
        $this->postJson(self::ENDPOINT, $payload)->assertUnprocessable()->assertJsonValidationErrors($field);
        $this->assertDatabaseCount('field_surveys', 0);
    }

    public static function invalidFields(): array
    {
        return [
            ['client_uuid', 'not-a-uuid'], ['area_sqm', 0], ['area_sqm', -1],
            ['area_sqm', '12.5'], ['area_sqm', true], ['area_sqm', []],
            ['captured_at', '2026-10-04'], ['captured_at', '2026-10-04T10:00:00'],
            ['captured_at', '2026-02-30T10:00:00Z'], ['captured_at', 'not-a-date'],
            ['captured_at', '0001-01-01T10:00:00Z'], ['captured_at', '9999-12-31T23:59:59-08:00'],
            ['district_code', 'foreign'], ['district_code', ['test-pilot']],
            ['polygon', 'not-geojson'], ['polygon', ['type' => 'MultiPolygon', 'coordinates' => []]],
            ['polygon', ['type' => 'Polygon', 'coordinates' => []]],
            ['polygon', ['type' => 'Polygon', 'coordinates' => [[[0, 0], [1, 0], [0, 1]]]]],
            ['polygon', ['type' => 'Polygon', 'coordinates' => [[[0, 0], [1, 0], [0, 1], [2, 2]]]]],
            ['polygon', ['type' => 'Polygon', 'coordinates' => [[[0, 0], [1, 0], [1, 0], [0, 0]]]]],
            ['polygon', ['type' => 'Polygon', 'coordinates' => [[[0, 0], [181, 0], [0, 1], [0, 0]]]]],
            ['polygon', ['type' => 'Polygon', 'coordinates' => [[[0, 0], [1, 0], [0, -91], [0, 0]]]]],
            ['polygon', ['type' => 'Polygon', 'coordinates' => [[[0, 0], ['1', 0], [0, 1], [0, 0]]]]],
            ['polygon', ['type' => 'Polygon', 'coordinates' => [[[0, 0], [1, 0, 50], [0, 1], [0, 0]]]]],
            ['polygon', ['type' => 'Polygon', 'coordinates' => [[[0, 0], [1, 0], [0, 1], [0, 0]], []]]],
            ['polygon', ['type' => 'Polygon', 'coordinates' => [array_fill(0, 10001, [0, 0])]]],
        ];
    }

    public function test_farmer_truckloads_and_reference_version_are_optional_and_stored(): void
    {
        $this->loginInspector();
        $payload = $this->payload() + ['farmer_reported_truckloads' => 3, 'cane_reference_version' => 1];
        $this->postJson(self::ENDPOINT, $payload)->assertCreated();
        $survey = FieldSurvey::query()->sole();
        $this->assertSame(3, $survey->farmer_reported_truckloads);
        $this->assertSame(1, $survey->cane_reference_version);

        $older = $this->payload();
        $this->postJson(self::ENDPOINT, $older)->assertCreated();
        $legacy = FieldSurvey::query()->where('client_uuid', $older['client_uuid'])->sole();
        $this->assertNull($legacy->farmer_reported_truckloads);
        $this->assertNull($legacy->cane_reference_version);

        $explicitNull = $this->payload() + ['farmer_reported_truckloads' => null, 'cane_reference_version' => null];
        $this->postJson(self::ENDPOINT, $explicitNull)->assertCreated();
        $zero = $this->payload() + ['farmer_reported_truckloads' => 0];
        $this->postJson(self::ENDPOINT, $zero)->assertCreated();
        $this->assertSame(0, FieldSurvey::query()->where('client_uuid', $zero['client_uuid'])->value('farmer_reported_truckloads'));
    }

    public function test_an_unknown_reference_version_is_accepted_and_stored_so_offline_surveys_are_not_dropped(): void
    {
        $this->loginInspector();
        $payload = $this->payload() + ['farmer_reported_truckloads' => 3, 'cane_reference_version' => 999999];
        $this->postJson(self::ENDPOINT, $payload)->assertCreated();
        $this->assertSame(999999, FieldSurvey::query()->sole()->cane_reference_version);
    }

    #[DataProvider('badTruckloads')]
    public function test_farmer_truckloads_outside_0_to_500_or_not_whole_are_rejected(mixed $value): void
    {
        $this->loginInspector();
        $this->postJson(self::ENDPOINT, $this->payload() + ['farmer_reported_truckloads' => $value])
            ->assertUnprocessable()->assertJsonValidationErrors('farmer_reported_truckloads');
        $this->assertSame(0, FieldSurvey::query()->count());
    }

    public static function badTruckloads(): array
    {
        return [[501], [-1], [2.5], ['three']];
    }

    public function test_a_replay_keeps_the_original_farmer_figure(): void
    {
        $this->loginInspector();
        $payload = $this->payload() + ['farmer_reported_truckloads' => 3, 'cane_reference_version' => 1];
        $this->postJson(self::ENDPOINT, $payload)->assertCreated();
        $this->postJson(self::ENDPOINT, [...$payload, 'farmer_reported_truckloads' => 9])->assertSuccessful();
        $this->assertSame(3, FieldSurvey::query()->sole()->farmer_reported_truckloads);
    }

    private function loginInspector(array $abilities = ['report:submit']): User
    {
        Auth::forgetGuards();
        $inspector = User::factory()->inDistrict($this->pilotDistrict())->create();
        $this->withToken($inspector->createToken('Pilot survey phone', $abilities)->plainTextToken);

        return $inspector;
    }

    private function payload(): array
    {
        return [
            'client_uuid' => (string) Str::uuid(),
            'polygon' => ['type' => 'Polygon', 'coordinates' => [[
                [122.95, 10.7], [122.951, 10.7], [122.95, 10.701], [122.95, 10.7],
            ]]],
            'area_sqm' => 6075.123,
            'captured_at' => '2026-10-04T10:30:12.123456+08:00',
            'district_code' => 'test-pilot',
        ];
    }

    private function affectedPolygon(): array
    {
        return ['type' => 'Polygon', 'coordinates' => [[
            [122.95, 10.7], [122.9502, 10.7], [122.95, 10.7002], [122.95, 10.7],
        ]]];
    }

    private function largeAffectedPolygon(float $offset = 0.0): array
    {
        $ring = [];
        for ($index = 0; $index < 5000; $index++) {
            $angle = 2 * M_PI * $index / 5000;
            $ring[] = [122.96 + $offset + 0.0001 * cos($angle), 10.71 + 0.0001 * sin($angle)];
        }
        $ring[] = $ring[0];

        return ['type' => 'Polygon', 'coordinates' => [$ring]];
    }
}
