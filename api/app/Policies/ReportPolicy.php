<?php

namespace App\Policies;

use App\Models\Report;
use App\Models\User;
use App\Security\DistrictAccess;

class ReportPolicy
{
    public function __construct(private readonly DistrictAccess $access) {}

    public function viewAny(User $user): bool
    {
        return $user->hasWebAccess();
    }

    public function view(User $user, Report $report): bool
    {
        return $user->hasWebAccess();
    }

    public function viewPossibleMatches(User $user, Report $report): bool
    {
        return $this->view($user, $report);
    }

    public function create(User $user): bool
    {
        return $this->access->inspector($user);
    }

    public function viewStatuses(User $user): bool
    {
        return $this->access->inspector($user);
    }

    public function review(User $user, Report $report): bool
    {
        return $this->view($user, $report);
    }

    public function linkDuplicate(User $user, Report $report): bool
    {
        return $this->view($user, $report);
    }

    /** Connecting a registered farmer to a case is an office decision (reviewer or admin). */
    public function manageFarmers(User $user, Report $report): bool
    {
        return $user->hasWebAccess() && $user->isOfficeUser();
    }

    /** A harvest is a record about the field, written by the office. It works on closed cases. */
    public function recordHarvest(User $user, Report $report): bool
    {
        return $this->view($user, $report) && $user->isOfficeUser();
    }
}
