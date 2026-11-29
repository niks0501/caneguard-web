<?php

namespace App\Actions\Auth;

use App\Actions\Notifications\ClearPushState;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

final class RevokeUserAuthentication
{
    public function handle(User $user): void
    {
        $user->tokens()->delete();
        // No session left to push to.
        ClearPushState::devices($user);
        // Versioning invalidates every session backend, even replayed/in-flight sessions.
        DB::table('users')->where('id', $user->getKey())->update([
            'remember_token' => null,
            'auth_version' => DB::raw('auth_version + 1'),
        ]);
        $user->auth_version = (int) DB::table('users')->where('id', $user->getKey())->value('auth_version');

        $session = app('session.store');
        if ((string) $session->get(Auth::guard('web')->getName()) === (string) $user->getAuthIdentifier()) {
            $session->getHandler()->destroy($session->getId());
        }

        DB::table((string) config('session.table', 'sessions'))
            ->where('user_id', $user->getAuthIdentifier())
            ->delete();
    }

    public function handleAuthorityChange(User $user, ?string $previousRole): void
    {
        // A mobile field reporter keeps its bearer session so uploads answer
        // CAPABILITY_REVOKED and /me can report ACCOUNT_DISABLED. Every other
        // authority change still revokes credentials immediately.
        if ($previousRole === User::ROLE_FIELD_REPORTER) {
            return;
        }

        $this->handle($user);
    }

    public function logoutCurrentWebSession(Request $request, User $user): void
    {
        if ((string) Auth::guard('web')->id() !== (string) $user->getAuthIdentifier()) {
            return;
        }

        Auth::guard('web')->logout();
        Auth::forgetGuards();

        if ($request->hasSession()) {
            $request->session()->invalidate();
            $request->session()->regenerateToken();
        }
    }
}
