<?php

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;

/** AC-C8: the estimate never reads model output or a share of the plot. */
class CaneArchitectureTest extends TestCase
{
    private const FORBIDDEN = ['confidence', 'predicted_label', 'affected_portion_percent'];

    public function test_cane_support_code_never_references_model_output_or_percent_affected(): void
    {
        $files = glob(__DIR__.'/../../app/Support/Cane/*.php');
        $this->assertNotEmpty($files);
        foreach ($files as $file) {
            $source = strtolower((string) file_get_contents($file));
            foreach (self::FORBIDDEN as $token) {
                $this->assertStringNotContainsString($token, $source, basename($file)." must not reference {$token}");
            }
        }
    }

    /** AC-W4 / AC-W5: nothing a farmer or a phone receives knows about exposure or pesos. */
    public function test_farmer_and_mobile_facing_code_never_mentions_exposure_or_pesos(): void
    {
        $files = [
            ...glob(__DIR__.'/../../app/Http/Resources/Mobile*.php'),
            ...glob(__DIR__.'/../../app/Http/Resources/FarmerInquiry*.php'),
            ...glob(__DIR__.'/../../app/Http/Controllers/Api/V*/Mobile*.php'),
            __DIR__.'/../../app/Support/FarmerNotificationCopy.php',
            __DIR__.'/../../app/Support/FarmerInquiryPresenter.php',
        ];
        $this->assertNotEmpty($files);
        foreach ($files as $file) {
            $source = (string) file_get_contents($file);
            foreach (['cane_value', 'exposure', '₱', 'value_at_stake', 'CaneReferenceSet'] as $token) {
                $this->assertStringNotContainsString($token, $source, basename($file)." must not mention {$token}");
            }
        }
    }

    public function test_the_guard_would_catch_a_forbidden_reference(): void
    {
        $dir = sys_get_temp_dir().'/cane-arch-'.bin2hex(random_bytes(4));
        mkdir($dir);
        file_put_contents($dir.'/Bad.php', '<?php $x = $report->predicted_label;');
        $hit = false;
        foreach (self::FORBIDDEN as $token) {
            $hit = $hit || str_contains(strtolower((string) file_get_contents($dir.'/Bad.php')), $token);
        }
        unlink($dir.'/Bad.php');
        rmdir($dir);
        $this->assertTrue($hit);
    }
}
