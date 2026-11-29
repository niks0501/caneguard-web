<?php

namespace App\Http\Requests;

use App\Security\FarmerCaseAccess;

class MobileNotificationMutationRequest extends ApiFormRequest
{
    public function authorize(): bool
    {
        return FarmerCaseAccess::mayUseNotificationFeed($this->user());
    }

    public function rules(): array
    {
        return [];
    }
}
