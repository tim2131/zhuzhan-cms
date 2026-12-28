<?php

namespace Tests\Feature;

use Tests\TestCase;

/** 後台 API 的基本防線：健康檢查正常、沒登入進不了後台、找不到的網址回 JSON 而不是錯誤頁 */
class ApiTest extends TestCase
{
    public function test_health(): void
    {
        $this->getJson('/api/health')->assertOk()->assertJsonPath('ok', true);
    }

    public function test_panel_needs_login(): void
    {
        foreach (['/api/auth/me', '/api/panel/contents', '/api/panel/contents/1'] as $url) {
            $this->getJson($url)->assertStatus(401);
        }
        // 沒帶防偽權杖的寫入，連登入檢查都到不了
        $this->postJson('/api/panel/contents', ['title' => 'x'])->assertStatus(403);
    }

    public function test_unknown_url_is_json_404(): void
    {
        $this->getJson('/api/no-such-thing')->assertNotFound()->assertHeader('Content-Type', 'application/json');
    }
}
