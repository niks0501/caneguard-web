<?php

namespace App\Http\Resources;

use App\Models\ReportFarmer;
use App\Support\MaskedEmail;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Office view of one farmer link: name, barangay and masked email only.
 *
 * @mixin ReportFarmer
 */
class ReportFarmerResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'uuid' => $this->farmer->uuid,
            'name' => $this->farmer->name,
            'barangay' => $this->farmer->barangay,
            'masked_email' => MaskedEmail::mask($this->farmer->email),
            'method' => $this->method,
            'linked_at' => $this->linked_at?->utc()->toISOString(),
        ];
    }
}
