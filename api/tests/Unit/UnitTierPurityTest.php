<?php

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;

/** The Unit tier stays framework-free: no Laravel TestCase, so no app boot, database or disk setup. */
class UnitTierPurityTest extends TestCase
{
    public function test_no_unit_test_uses_the_laravel_test_case_or_database_traits(): void
    {
        $files = glob(__DIR__.'/*Test.php');
        $this->assertNotEmpty($files);
        foreach (array_diff($files, [__FILE__]) as $file) {
            $source = (string) file_get_contents($file);
            $this->assertDoesNotMatchRegularExpression('/^use Tests\\\\TestCase;/m', $source, basename($file).' must extend PHPUnit\\Framework\\TestCase');
            $this->assertStringNotContainsString('RefreshDatabase', $source, basename($file).' must not touch the database');
            $this->assertStringNotContainsString('sleep(', $source, basename($file).' must not sleep on a real clock');
        }
    }
}
