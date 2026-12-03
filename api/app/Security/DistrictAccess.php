<?php

namespace App\Security;

use App\Models\District;
use App\Models\DistrictGrant;
use App\Models\DistrictMembership;
use App\Models\Report;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;

use function in_array;

final class DistrictAccess
{
    /**
     * Mobile write authority is derived from current inspector access, not
     * copied from the abilities minted into a bearer token at sign-in.
     *
     * @var array<int, string>
     */
    public const MOBILE_CAPABILITIES = [
        'report:submit',
        'survey:submit',
        'report:status',
        'assignment:read',
        'assignment:complete',
        'notification:read',
    ];

    /**
     * Registers a phone for push and edits its push preferences. Carried by every
     * current mobile token but kept out of MOBILE_CAPABILITIES: it grants no case
     * authority, so it is not reported as a capability and never gates a write.
     */
    public const DEVICE_WRITE = 'device:write';

    public function pilotId(): ?int
    {
        $code = trim((string) config('caneguard.pilot_district_code'));

        return $code === '' ? null : District::query()->where('code', $code)->value('id');
    }

    public function allows(?User $user, ?int $districtId, bool $lock = false): bool
    {
        // Web access is role-based. Membership is retained only for mobile field workflows.
        if ($user?->isWebUser()) {
            return $user->hasWebAccess();
        }

        return $user !== null && $user->is_active && $user->hasVerifiedEmail()
            && in_array($user->role, [User::ROLE_FIELD_REPORTER, ...User::officeRoles()], true)
            && $districtId !== null && $districtId === $this->pilotId()
            && DistrictMembership::query()->where('user_id', $user->getKey())
                ->where('district_id', $districtId)->whereNull('revoked_at')->when($lock, fn ($q) => $q->lockForUpdate())->first() !== null;
    }

    public function office(?User $user): bool
    {
        return $user?->hasWebAccess() === true;
    }

    public function inspector(?User $user): bool
    {
        return $user?->role === User::ROLE_FIELD_REPORTER && $this->allows($user, $this->pilotId());
    }

    public function grant(?User $user, string $ability, ?int $districtId, bool $lock = false): ?DistrictGrant
    {
        if ($user?->role !== User::ROLE_ADMIN || ! $this->allows($user, $districtId, $lock)
            || ! in_array($ability, DistrictGrant::ABILITIES, true)) {
            return null;
        }

        return DistrictGrant::query()->where('user_id', $user->getKey())
            ->where('district_id', $districtId)->where('ability', $ability)
            ->whereNull('revoked_at')->when($lock, fn ($q) => $q->lockForUpdate())->first();
    }

    /** Shared district ceiling; personal report reads further require ownership. */
    public function scope(Builder $query, ?User $user, bool $ownerOnly = true): Builder
    {
        if ($this->office($user)) {
            return $query;
        }

        if (! $this->allows($user, $this->pilotId())) {
            return $query->whereRaw('1 = 0');
        }

        $query->where($query->getModel()->qualifyColumn('district_id'), $this->pilotId());
        if ($ownerOnly && $user->role === User::ROLE_FIELD_REPORTER) {
            $query->where($query->getModel()->qualifyColumn('reporter_id'), $user->getKey());
        }

        return $query;
    }

    public function report(?User $user, Report $report, bool $assigned = false): bool
    {
        return $this->allows($user, $report->district_id)
            && ($user->isOfficeUser() || ($user->role === User::ROLE_FIELD_REPORTER
                && ((int) $report->reporter_id === (int) $user->getKey()
                    // Any round the user holds keeps its history readable; write
                    // authority stays with the assignee of the round itself.
                    // A withdrawn round grants nothing: the inspector lost access
                    // the moment the office pulled the visit.
                    || ($assigned && $report->fieldValidationAssignments()
                        ->notWithdrawn()
                        ->where('assignee_id', $user->getKey())
                        ->exists()))));
    }

    public function hasMobileCapability(?User $user, string $ability): bool
    {
        // Current identity is re-read so a role or status change committed after
        // the request loaded the user is not trusted. No lock spans this check and
        // the write, so a revocation committing after it is enforced on the next
        // request instead of being rolled into the current one.
        return in_array($ability, self::MOBILE_CAPABILITIES, true)
            && $user instanceof User
            && $this->inspector($user->fresh());
    }

    public function requireMobileCapability(?User $user, string $ability): void
    {
        if (! $this->hasMobileCapability($user, $ability)) {
            throw new MobileCapabilityRevoked;
        }
    }

    public function capabilities(User $user): array
    {
        return $this->inspector($user) ? self::MOBILE_CAPABILITIES : [];
    }
}
