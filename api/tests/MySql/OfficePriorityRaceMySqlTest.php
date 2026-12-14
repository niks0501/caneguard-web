<?php

namespace Tests\MySql;

use App\Actions\Reports\ChangeReportPriority;
use App\Models\Report;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Tests\TestCase;

/** Office priority plan: two reviewers cannot overwrite a decision made from the same version. */
class OfficePriorityRaceMySqlTest extends TestCase
{
    public function test_only_one_concurrent_mark_commits_its_reason(): void
    {
        $this->assertSame('mysql', DB::connection()->getDriverName());
        $this->assertMatchesRegularExpression('/^firstmate_[a-z0-9_]+$/D', DB::connection()->getDatabaseName());
        $reviewer = User::factory()->reviewer()->create();
        $other = User::factory()->reviewer()->create();
        $inspector = User::factory()->fieldReporter()->create();
        $report = Report::factory()->create(['reporter_id' => $inspector->id]);
        DB::disconnect();
        [$parent, $child] = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, 0);
        $pid = pcntl_fork();
        if ($pid === 0) {
            fclose($parent);
            DB::purge();
            try {
                fgets($child);
                fwrite($child, "ready\n");
                app(ChangeReportPriority::class)->handle($report, $other, true, 'Field access closes tomorrow.', 0);
                $result = 200;
            } catch (HttpException $error) {
                $result = $error->getStatusCode();
            } catch (\Throwable) {
                $result = 500;
            }
            fwrite($child, "$result\n");
            fclose($child);
            DB::disconnect();
            exit(0);
        }
        fclose($child);
        $this->assertGreaterThan(0, $pid);
        DB::purge();
        try {
            stream_set_timeout($parent, 10);
            DB::transaction(function () use ($report, $reviewer, $parent): void {
                Report::query()->lockForUpdate()->findOrFail($report->id);
                fwrite($parent, "start\n");
                $this->assertSame("ready\n", fgets($parent));
                app(ChangeReportPriority::class)->handle($report, $reviewer, true, 'Inspector requested a callback.', 0);
            });
            $this->assertSame("409\n", fgets($parent));
            $this->assertSame(1, $report->refresh()->lock_version);
            $this->assertSame('Inspector requested a callback.', $report->audits->sole()->reason);
        } finally {
            fclose($parent);
            pcntl_waitpid($pid, $status);
            $report->delete();
            User::query()->whereKey([$reviewer->id, $other->id, $inspector->id])->delete();
        }
    }
}
