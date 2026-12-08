<?php

namespace App\Notifications;

use App\Models\User;
use App\Notifications\Push\ExpoPushChannel;
use App\Notifications\Push\PushEligibility;
use Illuminate\Notifications\Notification;

class FarmerBroadcastNotification extends Notification
{
    public function __construct(
        string $recipientUuid,
        public readonly string $broadcastUuid,
        public readonly string $title,
        public readonly string $message,
    ) {
        $this->id = NotificationId::for($recipientUuid, 'farmer_broadcast:'.$broadcastUuid);
    }

    /**
     * @return array<int, string>
     */
    public function via(object $notifiable): array
    {
        return $notifiable instanceof User && app(PushEligibility::class)->forNewBroadcast($notifiable)
            ? ['database', ExpoPushChannel::class]
            : ['database'];
    }

    /**
     * @return array<string, mixed>
     */
    public function toDatabase(object $notifiable): array
    {
        return [
            'event_type' => 'farmer_broadcast',
            'title' => $this->title,
            'message' => $this->message,
            'broadcast_uuid' => $this->broadcastUuid,
        ];
    }
}
