<?php

namespace Tests\MySql;

use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class ReportFarmerMySqlSchemaTest extends TestCase
{
    public function test_report_farmers_keeps_its_unique_pair_and_lookup_indexes(): void
    {
        $this->assertSame('mysql', DB::connection()->getDriverName());
        $this->assertMatchesRegularExpression('/^(caneguard_test|firstmate_[a-z0-9_]+)$/D', DB::connection()->getDatabaseName());

        $indexes = DB::table('information_schema.statistics')
            ->where('table_schema', DB::connection()->getDatabaseName())
            ->where('table_name', 'report_farmers')
            ->orderBy('INDEX_NAME')->orderBy('SEQ_IN_INDEX')
            ->get()
            ->groupBy('INDEX_NAME')
            ->map(fn ($rows) => [
                'unique' => (int) $rows->first()->NON_UNIQUE === 0,
                'columns' => $rows->pluck('COLUMN_NAME')->all(),
            ]);

        $this->assertSame(['unique' => true, 'columns' => ['report_id', 'farmer_user_id']], $indexes->get('report_farmers_report_id_farmer_user_id_unique'));
        $this->assertSame(['unique' => false, 'columns' => ['farmer_user_id', 'state', 'report_id']], $indexes->get('report_farmers_farmer_user_id_state_report_id_index'));
        $this->assertSame(['unique' => false, 'columns' => ['report_id', 'state']], $indexes->get('report_farmers_report_id_state_index'));
        $this->assertTrue($indexes->get('report_farmers_uuid_unique')['unique']);

        $foreign = DB::table('information_schema.referential_constraints')
            ->where('constraint_schema', DB::connection()->getDatabaseName())
            ->where('table_name', 'report_farmers')
            ->pluck('DELETE_RULE', 'CONSTRAINT_NAME');
        $this->assertSame('CASCADE', $foreign['report_farmers_report_id_foreign']);
        $this->assertSame('RESTRICT', $foreign['report_farmers_farmer_user_id_foreign']);
        $this->assertSame('SET NULL', $foreign['report_farmers_linked_by_id_foreign']);
        $this->assertSame('SET NULL', $foreign['report_farmers_unlinked_by_id_foreign']);
    }
}
