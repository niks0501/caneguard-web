<?php

namespace App\Services;

use Illuminate\Support\Facades\Http;
use RuntimeException;

class BroadcastTranslator
{
    public function isEnabled(): bool
    {
        return (bool) config('services.broadcast_translation.enabled', false);
    }

    /**
     * Translate a broadcast headline and body between English ('en') and Tagalog ('tl').
     *
     * @return array{headline: string, body: string}
     */
    public function translate(string $headline, string $body, string $sourceLang, string $targetLang): array
    {
        if (! $this->isEnabled()) {
            throw new RuntimeException('Broadcast translation is disabled.');
        }

        $apiKey = config('services.broadcast_translation.google_api_key');
        if (! is_string($apiKey) || $apiKey === '') {
            throw new RuntimeException('Google Cloud Translation API key is not configured.');
        }

        $url = (string) config(
            'services.broadcast_translation.google_url',
            'https://translation.googleapis.com/language/translate/v2',
        );

        $response = Http::timeout(10)
            ->acceptJson()
            ->post($url.'?key='.urlencode($apiKey), [
                'q' => [$headline, $body],
                'source' => $sourceLang,
                'target' => $targetLang,
                'format' => 'text',
            ]);

        if (! $response->successful()) {
            throw new RuntimeException('Translation provider returned status '.$response->status().'.');
        }

        $translations = $response->json('data.translations');
        if (! is_array($translations) || count($translations) < 2) {
            throw new RuntimeException('Translation provider returned an unexpected payload.');
        }

        $translatedHeadline = $translations[0]['translatedText'] ?? null;
        $translatedBody = $translations[1]['translatedText'] ?? null;

        if (! is_string($translatedHeadline) || ! is_string($translatedBody)) {
            throw new RuntimeException('Translation provider omitted translated text.');
        }

        return [
            'headline' => html_entity_decode($translatedHeadline, ENT_QUOTES | ENT_HTML5, 'UTF-8'),
            'body' => html_entity_decode($translatedBody, ENT_QUOTES | ENT_HTML5, 'UTF-8'),
        ];
    }
}
