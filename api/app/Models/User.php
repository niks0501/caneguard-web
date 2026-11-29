<?php

namespace App\Models;

use App\Actions\Auth\RevokeUserAuthentication;
use App\Actions\Notifications\ClearPushState;
use Database\Factories\UserFactory;
use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Casts\Attribute;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\Relations\MorphMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\HasApiTokens;
use Laravel\Sanctum\NewAccessToken;

#[Fillable(['name', 'email', 'password', 'role'])]
#[Hidden(['password', 'remember_token', 'auth_version'])]
class User extends Authenticatable implements MustVerifyEmail
{
    protected $attributes = ['access_version' => 1, 'registration_origin' => 'unknown', 'is_active' => true, 'auth_version' => 1];

    // Resolve the SQL increment before updated observers/DTOs inspect the saved identity.
    protected array $refreshes = ['access_version'];

    /** Notifications use the model that stamps the server taxonomy on create. */
    public function notifications(): MorphMany
    {
        return $this->morphMany(UserNotification::class, 'notifiable')->latest();
    }

    public const ROLE_FARMER = 'farmer';

    public const ROLE_FIELD_REPORTER = 'field_reporter';

    public const ROLE_REVIEWER = 'reviewer';

    public const ROLE_ADMIN = 'admin';

    /** @use HasFactory<UserFactory> */
    use HasApiTokens {
        createToken as private createSanctumToken;
    }

    use HasFactory, HasUuids, Notifiable;

    public function createToken(string $name, array $abilities = ['*'], ?\DateTimeInterface $expiresAt = null): NewAccessToken
    {
        $maximum = now()->addDays(30);
        $expiry = $expiresAt === null || $expiresAt > $maximum ? $maximum : $expiresAt;

        return $this->createSanctumToken($name, $abilities, $expiry);
    }

    /**
     * Get the columns that should receive unique identifiers.
     *
     * @return array<int, string>
     */
    public function uniqueIds(): array
    {
        return ['uuid'];
    }

    /**
     * Get the roles supported by the current authorization model.
     *
     * @return array<int, string>
     */
    public static function roles(): array
    {
        return [
            self::ROLE_FARMER,
            self::ROLE_FIELD_REPORTER,
            self::ROLE_REVIEWER,
            self::ROLE_ADMIN,
        ];
    }

    /**
     * Get the roles that can use the broad office workspace and queues.
     *
     * @return array<int, string>
     */
    public static function officeRoles(): array
    {
        return [
            self::ROLE_REVIEWER,
            self::ROLE_ADMIN,
        ];
    }

    /**
     * Get the roles that can use the authenticated Web workspace.
     *
     * @return array<int, string>
     */
    public static function webRoles(): array
    {
        return [
            ...self::officeRoles(),
        ];
    }

    public function isMobileUser(): bool
    {
        return $this->hasVerifiedEmail() && in_array($this->role, [self::ROLE_FARMER, self::ROLE_FIELD_REPORTER], true);
    }

    /**
     * Which app a person signs in to after proving control of an auth link.
     * Role only: callers may reveal it solely after that proof succeeds.
     */
    public function signInSurface(): string
    {
        return in_array($this->role, [self::ROLE_FARMER, self::ROLE_FIELD_REPORTER], true) ? 'mobile' : 'web';
    }

    public function localeHint(): string
    {
        return $this->role === self::ROLE_FARMER ? 'tl' : 'en';
    }

    public function holdsMobileInspectorSession(): bool
    {
        return $this->tokens->contains(
            static fn (PersonalAccessToken $token): bool => $token->isMobileInspectorSession(),
        );
    }

    protected static function booted(): void
    {
        static::updating(function (self $user): void {
            if ($user->isDirty(['name', 'role', 'email', 'email_verified_at', 'password', 'biometric_enabled', 'registration_origin', 'is_active'])) {
                // Security writers may hold an older model than a concurrent grant decision.
                $user->access_version = DB::raw('access_version + 1');
            }
        });
        static::updated(function (self $user): void {
            if ($user->wasChanged(['role', 'is_active'])) {
                // A changed role or a disabled account must stop receiving push, even where the bearer session is kept.
                ClearPushState::devices($user);
                if ($user->wasChanged('role')) {
                    // Preferences are stored as differences from the role defaults; a new role starts from its own.
                    NotificationPreference::query()->where('user_id', $user->getKey())->delete();
                }
                DistrictGrant::query()->where('user_id', $user->id)->update([
                    'revoked_at' => now()->utc(),
                    'revision' => DB::raw('revision + 1'),
                ]);
                app(RevokeUserAuthentication::class)->handleAuthorityChange(
                    $user,
                    (string) $user->getOriginal('role'),
                );
            }
        });
    }

    public function isOfficeUser(): bool
    {
        return in_array($this->role, self::officeRoles(), true);
    }

    public function isWebUser(): bool
    {
        return in_array($this->role, self::webRoles(), true);
    }

    public function hasWebAccess(): bool
    {
        return $this->is_active && $this->hasVerifiedEmail() && $this->isWebUser();
    }

    /**
     * Onboarding is complete when the marker is set, the account was created by public signup (a holder-chosen
     * password), or a successful password reset or change is on record. Email changes and authority changes never
     * complete it, and a verified email alone does not either. Evidence is read live inside the caller's locked
     * transaction, so a success row written by an older release after the backfill is honored immediately; the marker
     * is only a fast path.
     */
    public function hasCompletedOnboarding(): bool
    {
        return $this->onboarded_at !== null
            || $this->registration_origin === 'public_signup'
            || SecurityAudit::query()
                ->where('target_user_id', $this->getKey())
                ->where('outcome', SecurityAudit::OUTCOME_SUCCESS)
                ->whereIn('action', SecurityAudit::ONBOARDING_EVIDENCE_ACTIONS)
                ->exists();
    }

    /** Marks accounts whose history records a holder-chosen password: a public signup, or a successful reset or change. */
    public static function backfillOnboardedAt(): int
    {
        $passwordSet = DB::table('security_audits')
            ->whereNotNull('target_user_id')
            ->where('outcome', SecurityAudit::OUTCOME_SUCCESS)
            ->whereIn('action', SecurityAudit::ONBOARDING_EVIDENCE_ACTIONS)
            ->select('target_user_id');

        return DB::table('users')
            ->whereNull('onboarded_at')
            ->where(fn ($query) => $query->whereIn('id', $passwordSet)->orWhere('registration_origin', 'public_signup'))
            ->update(['onboarded_at' => now()]);
    }

    public function isActiveAdmin(): bool
    {
        return $this->hasWebAccess() && $this->role === self::ROLE_ADMIN;
    }

    public function accountReview(): HasOne
    {
        return $this->hasOne(AccountReview::class);
    }

    public function districtMemberships(): HasMany
    {
        return $this->hasMany(DistrictMembership::class);
    }

    public function districtGrants(): HasMany
    {
        return $this->hasMany(DistrictGrant::class);
    }

    /**
     * Cases an office reviewer has connected this farmer to.
     *
     * @return HasMany<ReportFarmer, $this>
     */
    public function farmerCaseLinks(): HasMany
    {
        return $this->hasMany(ReportFarmer::class, 'farmer_user_id');
    }

    /**
     * @return HasMany<Report, $this>
     */
    public function submittedReports(): HasMany
    {
        return $this->hasMany(Report::class, 'reporter_id');
    }

    /**
     * @return HasMany<Report, $this>
     */
    public function reviewedReports(): HasMany
    {
        return $this->hasMany(Report::class, 'reviewer_id');
    }

    /**
     * @return HasMany<FieldValidationAssignment, $this>
     */
    public function fieldValidationAssignments(): HasMany
    {
        return $this->hasMany(FieldValidationAssignment::class, 'assignee_id');
    }

    /**
     * @return HasMany<FieldValidationAssignment, $this>
     */
    public function createdFieldValidationAssignments(): HasMany
    {
        return $this->hasMany(FieldValidationAssignment::class, 'assigned_by_id');
    }

    protected function accessVersion(): Attribute
    {
        return Attribute::get(fn ($value) => (int) $value);
    }

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'onboarded_at' => 'datetime',
            'biometric_enabled' => 'boolean',
            'is_active' => 'boolean',
            'auth_version' => 'integer',
            'password' => 'hashed',
        ];
    }
}
