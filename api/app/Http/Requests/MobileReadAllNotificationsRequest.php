<?php

namespace App\Http\Requests;

use App\Security\FarmerCaseAccess;

class MobileReadAllNotificationsRequest extends ReadAllNotificationsRequest
{
    public function authorize(): bool
    {
        return FarmerCaseAccess::mayUseNotificationFeed($this->user());
    }
}
