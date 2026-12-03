<?php

namespace App\Actions\Auth;

use App\Actions\Notifications\ClearPushState;
use App\Models\SecurityAudit;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;

/**
 * An administrator's explicit "sign this inspector's phone out". Automatic
 * disable/revoke keeps the inspector's bearer so uploads answer
 * CAPABILITY_REVOKED (auth-v1); this is the deliberate, audited way to end the
 * phone session itself. Web sessions and the account's authority are untouched.
 */
final class RevokeInspectorMobileSessions
{
    /** @return int Number of mobile tokens removed. */
    public function handle(User $actor, User $target, string $password): int
    {
        abort_unless($target->role === User::ROLE_FIELD_REPORTER, 404);
        Gate::forUser($actor)->authorize('manageLegacy', $target);
        abort_if($actor->is($target), 422, 'You cannot change your own sessions.');
        if (! app(CheckStepUpPassword::class)->handle($actor, $password, 'inspector_mobile_sessions_revoked', $target)) {
            throw ValidationException::withMessages(['current_password' => ['The current password is incorrect.']]);
        }

        return DB::transaction(function () use ($actor, $target): int {
            $tokens = $target->tokens()->where('name', 'like', IssueMobileToken::TOKEN_NAME_PREFIX.'%')->get();
            foreach ($tokens as $token) {
                app(RecordSecurityAudit::class)->handle(
                    SecurityAudit::ACTION_MOBILE_DEVICE_REVOCATION,
                    SecurityAudit::OUTCOME_SUCCESS,
                    $actor,
                    $target,
                    ['token_id' => $token->getKey(), 'by' => 'administrator'],
                );
                $token->delete();
            }
            ClearPushState::devices($target);

            return $tokens->count();
        });
    }
}
