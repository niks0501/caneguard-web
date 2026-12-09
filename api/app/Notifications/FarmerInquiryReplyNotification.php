<?php

namespace App\Notifications;

use App\Models\User;
use App\Notifications\Push\ExpoPushChannel;
use App\Notifications\Push\PushEligibility;
use App\Support\FarmerNotificationCopy;
use Illuminate\Notifications\Notification;

class FarmerInquiryReplyNotification extends Notification
{
    public const EVENT_TYPE = 'farmer_inquiry_reply';

    public function __construct(User $farmer, public readonly string $inquiryUuid)
    {
        $this->id = NotificationId::for($farmer->uuid, self::EVENT_TYPE.':'.$inquiryUuid);
    }

    public function via(object $notifiable): array
    {
        return $notifiable instanceof User && app(PushEligibility::class)->forNewInquiryReply($notifiable, $this->inquiryUuid)
            ? ['database', ExpoPushChannel::class]
            : ['database'];
    }

    public function toDatabase(object $notifiable): array
    {
        $copy = FarmerNotificationCopy::item(self::EVENT_TYPE, $notifiable, '');

        return [
            'event_type' => self::EVENT_TYPE,
            'title' => $copy['title'],
            'message' => $copy['message'],
            'inquiry_uuid' => $this->inquiryUuid,
        ];
    }
}
