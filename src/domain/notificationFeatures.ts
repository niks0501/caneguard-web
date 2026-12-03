/**
 * Web accounts are office users and never receive mobile push, so the push
 * preferences dialog and the mobile Devices tab are hidden on Web (audit
 * TD-5, option A). Flip this only when Web gains its own push channel.
 * Inspector phone sign-out lives on the account detail page instead.
 */
export const WEB_MOBILE_PUSH_SETTINGS_ENABLED = false;
