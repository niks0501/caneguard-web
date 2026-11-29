<?php

namespace Database\Factories;

use App\Models\Report;
use App\Models\ReportFarmer;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<ReportFarmer>
 */
class ReportFarmerFactory extends Factory
{
    protected $model = ReportFarmer::class;

    public function definition(): array
    {
        return [
            'report_id' => Report::factory(),
            'farmer_user_id' => User::factory()->farmer(),
            'method' => ReportFarmer::METHOD_OFFICE_LINKED,
            'state' => ReportFarmer::STATE_ACTIVE,
            'linked_by_id' => User::factory()->reviewer(),
            'linked_at' => now(),
        ];
    }

    public function unlinked(string $reason = 'Linked to the wrong person.'): static
    {
        return $this->state(fn () => [
            'state' => ReportFarmer::STATE_UNLINKED,
            'unlinked_at' => now(),
            'unlink_reason' => $reason,
        ]);
    }
}
