<?php

namespace App\Console\Commands;

use App\Actions\Notifications\CreateLifecycleNotifications;
use Illuminate\Console\Command;

class DeriveFollowUpDueNotifications extends Command
{
    protected $signature = 'notifications:derive-follow-up-due';

    protected $description = 'Create follow-up reminder and follow-up-due notifications for open field validation rounds';

    public function handle(CreateLifecycleNotifications $notifications): int
    {
        $created = $notifications->ensureFollowUpDueNotifications();
        $reminders = $notifications->ensureFollowUpReminderNotifications();

        $this->info("Created {$created} follow-up due notifications.");
        $this->info("Created {$reminders} follow-up reminder notifications.");

        return self::SUCCESS;
    }
}
