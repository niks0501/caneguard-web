<?php

namespace Tests\MySql;

use App\Models\FarmerInquiry;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

/** The approved follow-up plan requires conflicting writers to serialize on MySQL. */
class FarmerInquiryFollowupRaceMySqlTest extends TestCase
{
    public function test_answer_racing_with_withdrawal_keeps_round_and_photo_consistent(): void
    {
        $this->raceAnswerWith('withdraw');
    }

    public function test_answer_racing_with_final_reply_keeps_round_and_inquiry_consistent(): void
    {
        $this->raceAnswerWith('reply');
    }

    private function raceAnswerWith(string $operation): void
    {
        $this->assertSame('mysql', DB::connection()->getDriverName());
        $this->assertMatchesRegularExpression('/^(caneguard_test|firstmate_[a-z0-9_]+)$/D', DB::connection()->getDatabaseName());
        $this->assertTrue(function_exists('pcntl_fork'));
        $farmer = User::factory()->farmer()->create();
        $reviewer = User::factory()->reviewer()->create();
        $token = $farmer->createToken('phone', ['farmer:inquiry'])->plainTextToken;
        $inquiry = FarmerInquiry::query()->create(['user_id' => $farmer->id, 'client_uuid' => (string) Str::uuid(), 'barangay' => 'Aga', 'status' => 'reviewing']);
        $round = $inquiry->followups()->create(['ask_key' => (string) Str::uuid(), 'requested' => 'photo', 'prompt' => 'Show the leaf.']);
        $directory = sys_get_temp_dir().'/cg-followup-race-'.Str::uuid();
        mkdir($directory, 0700);
        mkdir("$directory/disk", 0700);
        config(['filesystems.disks.local.root' => "$directory/disk"]);
        Storage::forgetDisk('local');
        $children = [];
        try {
            DB::disconnect();
            foreach ([0, 1] as $index) {
                $pid = pcntl_fork();
                if ($pid === -1) {
                    throw new \RuntimeException('Could not start MySQL race worker.');
                }
                if ($pid === 0) {
                    try {
                        DB::purge();
                        $this->app['auth']->forgetGuards();
                        if ($index === 1) {
                            $this->actingAs(User::findOrFail($reviewer->id), 'web');
                        }
                        touch("$directory/ready-$index");
                        while (! file_exists("$directory/start")) {
                            usleep(1000);
                        }
                        if ($index === 0) {
                            $image = imagecreatetruecolor(40, 30);
                            imagefill($image, 0, 0, (int) imagecolorallocate($image, 30, 120, 40));
                            ob_start();
                            imagejpeg($image);
                            $photo = UploadedFile::fake()->createWithContent('leaf.jpg', (string) ob_get_clean());
                            $response = $this->withToken($token)->post("/api/v1/mobile/farmer/inquiries/{$inquiry->uuid}/followups/{$round->uuid}/answer", ['client_uuid' => (string) Str::uuid(), 'photo' => $photo], ['Accept' => 'application/json']);
                        } elseif ($operation === 'withdraw') {
                            $response = $this->postJson("/api/v1/farmer-inquiries/{$inquiry->uuid}/followups/{$round->uuid}/withdraw", ['expected_lock_version' => 1]);
                        } else {
                            $response = $this->postJson("/api/v1/farmer-inquiries/{$inquiry->uuid}/replies", ['expected_lock_version' => 1, 'body' => 'Check the new leaves.']);
                        }
                        file_put_contents("$directory/result-$index", (string) $response->getStatusCode());
                    } catch (\Throwable $error) {
                        file_put_contents("$directory/result-$index", get_class($error));
                    }
                    DB::disconnect();
                    exit(0);
                }
                $children[] = $pid;
            }
            $deadline = microtime(true) + 10;
            while ((! file_exists("$directory/ready-0") || ! file_exists("$directory/ready-1")) && microtime(true) < $deadline) {
                usleep(1000);
            }
            $this->assertFileExists("$directory/ready-0");
            $this->assertFileExists("$directory/ready-1");
            touch("$directory/start");
            foreach ($children as $pid) {
                pcntl_waitpid($pid, $status);
                $this->assertSame(0, pcntl_wexitstatus($status));
            }
            $children = [];
            DB::purge();
            $answer = file_get_contents("$directory/result-0");
            $office = file_get_contents("$directory/result-1");
            $latest = $round->fresh();
            $this->assertSame('reviewing', $inquiry->fresh()->status);
            $this->assertSame(2, $inquiry->fresh()->lock_version);
            if ($operation === 'reply') {
                $this->assertSame(['200', '409'], [$answer, $office]);
            } else {
                $this->assertContains([$answer, $office], [['200', '409'], ['409', '200']]);
            }
            $this->assertSame($answer === '200', $latest->answered_at !== null);
            $this->assertSame($operation === 'withdraw' && $office === '200', $latest->withdrawn_at !== null);
            $this->assertCount($answer === '200' ? 1 : 0, Storage::disk('local')->allFiles('farmer-inquiries'));
            if ($answer === '200') {
                Storage::disk('local')->assertExists($latest->photo_path);
            }
        } finally {
            touch("$directory/start");
            foreach ($children as $pid) {
                pcntl_waitpid($pid, $status);
            }
            DB::purge();
            FarmerInquiry::query()->whereKey($inquiry->id)->delete();
            User::query()->whereKey([$farmer->id, $reviewer->id])->delete();
            Storage::disk('local')->deleteDirectory('farmer-inquiries');
            rmdir("$directory/disk");
            foreach (glob("$directory/*") ?: [] as $file) {
                unlink($file);
            }
            rmdir($directory);
        }
    }

    public function test_distinct_asks_with_the_same_version_have_one_winner(): void
    {
        $this->assertSame('mysql', DB::connection()->getDriverName());
        $this->assertMatchesRegularExpression('/^(caneguard_test|firstmate_[a-z0-9_]+)$/D', DB::connection()->getDatabaseName());
        $this->assertTrue(function_exists('pcntl_fork'), 'MySQL concurrency requires pcntl.');
        config(['caneguard.farmer.followups_enabled' => true]);
        $farmer = User::factory()->farmer()->create();
        $reviewer = User::factory()->reviewer()->create();
        $inquiry = FarmerInquiry::query()->create(['user_id' => $farmer->id, 'client_uuid' => (string) Str::uuid(), 'barangay' => 'Aga', 'status' => 'reviewing']);
        $directory = sys_get_temp_dir().'/cg-followup-race-'.Str::uuid();
        mkdir($directory, 0700);
        $children = [];
        try {
            DB::disconnect();
            foreach ([0, 1] as $index) {
                $pid = pcntl_fork();
                if ($pid === -1) {
                    throw new \RuntimeException('Could not start MySQL race worker.');
                }
                if ($pid === 0) {
                    try {
                        DB::purge();
                        $this->actingAs(User::findOrFail($reviewer->id), 'web');
                        touch("$directory/ready-$index");
                        while (! file_exists("$directory/start")) {
                            usleep(1000);
                        }
                        $response = $this->postJson("/api/v1/farmer-inquiries/{$inquiry->uuid}/followups", [
                            'client_uuid' => (string) Str::uuid(), 'expected_lock_version' => 1,
                            'requested' => 'information', 'prompt' => 'When did it start?',
                        ]);
                        file_put_contents("$directory/result-$index", (string) $response->getStatusCode());
                    } catch (\Throwable $error) {
                        file_put_contents("$directory/result-$index", get_class($error));
                    }
                    DB::disconnect();
                    exit(0);
                }
                $children[] = $pid;
            }
            $deadline = microtime(true) + 10;
            while ((! file_exists("$directory/ready-0") || ! file_exists("$directory/ready-1")) && microtime(true) < $deadline) {
                usleep(1000);
            }
            $this->assertFileExists("$directory/ready-0");
            $this->assertFileExists("$directory/ready-1");
            touch("$directory/start");
            foreach ($children as $pid) {
                pcntl_waitpid($pid, $status);
                $this->assertSame(0, pcntl_wexitstatus($status));
            }
            $children = [];
            DB::purge();
            $results = [file_get_contents("$directory/result-0"), file_get_contents("$directory/result-1")];
            sort($results);
            $this->assertSame(['200', '409'], $results);
            $this->assertSame(1, $inquiry->fresh()->followups()->whereNull('answered_at')->whereNull('withdrawn_at')->count());
            $this->assertSame(2, $inquiry->fresh()->lock_version);
        } finally {
            touch("$directory/start");
            foreach ($children as $pid) {
                pcntl_waitpid($pid, $status);
            }
            DB::purge();
            FarmerInquiry::query()->whereKey($inquiry->id)->delete();
            User::query()->whereKey([$farmer->id, $reviewer->id])->delete();
            foreach (glob("$directory/*") ?: [] as $file) {
                unlink($file);
            }
            rmdir($directory);
        }
    }
}
