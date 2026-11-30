<?php

namespace App\Console\Commands;

use App\Models\PendingPush;
use App\Notifications\Push\PushDispatcher;
use Illuminate\Console\Command;

class FlushPendingPushesCommand extends Command
{
    protected $signature = 'notifications:flush-pushes';

    protected $description = 'Send pushes whose burst window or quiet hours have ended (safety net for delayed jobs).';

    public function handle(PushDispatcher $dispatcher): int
    {
        PendingPush::query()->where('release_at', '<=', now())->distinct()->pluck('user_id')
            ->each(fn (int $userId) => $dispatcher->flush($userId));

        return self::SUCCESS;
    }
}
