<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    // Expo push. Disabled by default so dev and test never reach Expo.
    'expo' => [
        'enabled' => (bool) env('EXPO_PUSH_ENABLED', false),
        'access_token' => env('EXPO_ACCESS_TOKEN'),
        'url' => env('EXPO_PUSH_URL', 'https://exp.host/--/api/v2/push/send'),
        // Events of one type within this window become one push.
        'burst_window_seconds' => (int) env('EXPO_PUSH_BURST_WINDOW', 30),
    ],

    // Automatic broadcast translation (Google Cloud Translation). Off by default.
    'broadcast_translation' => [
        'enabled' => (bool) env('CANEGUARD_BROADCAST_TRANSLATION_ENABLED', false),
        'google_api_key' => env('GOOGLE_CLOUD_TRANSLATE_API_KEY'),
        'google_url' => env('GOOGLE_CLOUD_TRANSLATE_URL', 'https://translation.googleapis.com/language/translate/v2'),
    ],

];
