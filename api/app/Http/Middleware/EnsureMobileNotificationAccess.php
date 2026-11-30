<?php

namespace App\Http\Middleware;

use App\Models\User;
use App\Support\FarmerAccess;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Who may reach the mobile notification feed: an inspector, exactly as before, or a
 * farmer while the farmer notification switch is on. A farmer never passes
 * `inspector.access`; the ability and the farmer-case scope do the rest. With the
 * switch off, farmers get the same 403 as before this feature existed.
 */
final class EnsureMobileNotificationAccess
{
    public function __construct(private readonly EnsureInspectorAccess $inspector) {}

    public function handle(Request $request, Closure $next): Response
    {
        // While the switch is off a farmer is refused exactly as before: 403 from the inspector gate.
        if ($request->user()?->role === User::ROLE_FARMER && FarmerAccess::notificationsEnabled()) {
            return $next($request);
        }

        return $this->inspector->handle($request, $next);
    }
}
