<?php

namespace App\Jobs;

use App\Notifications\Push\PushDispatcher;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;

class FlushPendingPushes implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable;

    public int $tries = 3;

    /** @return array<int, int> */
    public function backoff(): array
    {
        return [30, 120];
    }

    public function __construct(public readonly int $userId) {}

    public function handle(PushDispatcher $dispatcher): void
    {
        $dispatcher->flush($this->userId);
    }
}
