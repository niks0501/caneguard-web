<?php

namespace App\Http\Requests;

use App\Security\FarmerCaseAccess;

class MobileUpdateNotificationRequest extends UpdateNotificationRequest
{
    public function authorize(): bool
    {
        return FarmerCaseAccess::mayUseNotificationFeed($this->user());
    }
}
