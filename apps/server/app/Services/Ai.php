<?php
namespace App\Services;

use App\Support\ApiError;
use App\Support\Ctx;
use App\Support\Db;
use App\Support\J;
use App\Support\Sanitizer;
use App\Support\Shared;
use DOMElement;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Masterminds\HTML5;

/**
 * AI 助手：呼叫 OpenAI 相容介面的免費供應商（Gemini、Groq、OpenRouter），把回覆轉成編輯器可以套用的動作。
 * - 金鑰只在伺服器的環境變數，不會送到瀏覽器
 * - AI 回傳的 HTML 一律經過 Sanitizer 白名單淨化，再限制只能用站內圖片與築站的元件
 * - 次數：每位訪客每小時／每天、全站每天各有上限（免費額度有限）
 */
final class Ai
{
    /** 設定了金鑰的供應商（測試環境另有不連網的模擬供應商） */
    public static function providers(): array
    {
        $out = [];
        foreach (Shared::c('ai')['providers'] as $p) {
            $key = (string) (config('zz.ai.keys')[$p['env']] ?? '');
            if ($key !== '') $out[$p['key']] = $p + ['secret' => $key];
        }
        if (self::mockAllowed()) $out['mock'] = ['key' => 'mock', 'label' => '模擬（測試用）', 'base' => '', 'vision' => true, 'secret' => 'mock', 'include' => '.', 'exclude' => '^$', 'prefer' => [], 'modelsEnv' => ''];
        return $out;
    }

    private static function mockAllowed(): bool
    {
        return !app()->isProduction() && (bool) config('zz.ai.mock');
    }

    public static function limits(): array { return Shared::c('ai')['limits']; }

    /** 供應商的模型清單：向供應商查詢（模型常換代），快取 6 小時；查不到就用環境變數指定的清單 */
    public static function models(array $p): array
    {
        if ($p['key'] === 'mock') return ['mock-fast', 'mock-pro'];
        $fixed = array_values(array_filter(array_map('trim', explode(',', (string) (config('zz.ai.models')[$p['modelsEnv']] ?? '')))));
        if ($fixed) return $fixed;
        $ck = 'zz:ai:models:' . $p['key'];
        $cached = Cache::get($ck);
        if (is_array($cached)) return $cached;
        $ids = [];
        try {
            $r = Http::withToken($p['secret'])->acceptJson()->timeout(10)->get($p['base'] . '/models');
            if ($r->successful()) foreach ((array) ($r->json('data') ?? []) as $m) if (is_array($m) && is_string($m['id'] ?? null)) $ids[] = preg_replace('#^models/#', '', $m['id']);
        } catch (\Throwable) { /* 查不到：短暫快取空清單，避免每次都等逾時 */ }
        $ids = array_values(array_unique(array_filter($ids, fn ($id) => preg_match('/' . $p['include'] . '/i', $id) && !preg_match('/' . $p['exclude'] . '/i', $id) && preg_match('/^[A-Za-z0-9._:\/-]{1,80}$/', $id))));
        usort($ids, fn ($a, $b) => self::rank($p, $b) <=> self::rank($p, $a) ?: strcmp($a, $b));
        $ids = array_slice($ids, 0, 8);
        Cache::put($ck, $ids, $ids ? 21600 : 300);
        return $ids;
    }

    /** 排序：偏好的關鍵字優先、版本新的優先、預覽版與實驗版排後面 */
    private static function rank(array $p, string $id): float
    {
        $s = 0.0;
        foreach (array_values($p['prefer']) as $i => $k) if (stripos($id, $k) !== false) $s += 100 - $i * 10;
        if (stripos($id, 'lite') !== false) $s -= 20;
        if (preg_match('/preview|exp|beta/i', $id)) $s -= 30;
        if (preg_match('/(\d+(?:\.\d+)?)/', $id, $m)) $s += (float) $m[1];
        return $s;
    }

    /** 給前端的目錄：哪些供應商可用、各自的模型、目前用量 */
    public static function catalog(Ctx $ctx): array
    {
        $web = $ctx->site['settings']['web']['ai'] ?? [];
        $providers = [];
        foreach (self::providers() as $p) {
            $models = self::models($p);
            if (!$models) continue;
            $providers[] = ['key' => $p['key'], 'label' => $p['label'], 'vision' => (bool) $p['vision'], 'models' => $models];
        }
        $def = null;
        foreach ($providers as $p) if ($p['key'] === ($web['provider'] ?? '')) $def = $p;
        $def ??= $providers[0] ?? null;
        $model = $def && in_array($web['model'] ?? '', $def['models'], true) ? $web['model'] : ($def['models'][0] ?? null);
        $L = self::limits();
        return [
            'enabled' => !empty($web['enabled']), 'canUse' => self::canUse($ctx), 'configured' => (bool) $providers,
            'providers' => $providers, 'default' => $def ? ['provider' => $def['key'], 'model' => $model] : null,
            'usage' => self::usage($ctx),
            'limits' => ['promptMax' => $L['promptMax'], 'attachMax' => $L['attachMax'], 'imageMaxBytes' => $L['imageMaxBytes'], 'textMaxChars' => $L['textMaxChars']],
        ];
    }

    public static function canUse(Ctx $ctx): bool
    {
        return $ctx->has('ai.use') && (bool) array_filter(['page.edit', 'post.edit', 'theme.edit', 'page.template', 'post.template'], fn ($x) => $ctx->has($x));
    }

    /** 這位訪客的用量（每小時、每天）；站長（正式模式）每天的上限較高 */
    public static function usage(Ctx $ctx): array
    {
        $L = self::limits();
        $owner = !empty($ctx->sandbox['permanent']);
        $sbx = $ctx->sbx();
        $hour = (int) Db::val('SELECT COUNT(*) FROM ai_usage WHERE sandbox_id = ? AND created_at >= ?', [$sbx, J::now(-3600)]);
        $day = (int) Db::val('SELECT COUNT(*) FROM ai_usage WHERE sandbox_id = ? AND created_at >= ?', [$sbx, J::now(-86400)]);
        return ['hour' => $hour, 'day' => $day, 'perHour' => $owner ? 60 : $L['perHour'], 'perDay' => $owner ? $L['ownerPerDay'] : $L['perDay']];
    }

    private static function globalKey(): string { return 'ai:' . gmdate('Ymd', time() + 8 * 3600); }

    /** 呼叫前檢查次數；超過回 429 */
    public static function checkQuota(Ctx $ctx): void
    {
        $u = self::usage($ctx);
        if ($u['hour'] >= $u['perHour']) throw new ApiError(429, "AI 助手每小時最多使用 {$u['perHour']} 次，請稍後再試", 'AI_LIMIT');
        if ($u['day'] >= $u['perDay']) throw new ApiError(429, "AI 助手每天最多使用 {$u['perDay']} 次，明天再來試試", 'AI_LIMIT');
        $g = (int) (Db::val('SELECT n FROM counters WHERE k = ?', [self::globalKey()]) ?? 0);
        if ($g >= (int) (config('zz.ai.global_per_day') ?? self::limits()['globalPerDay'])) throw new ApiError(429, '今天全站的免費 AI 額度用完了，明天再來試試', 'AI_LIMIT');
    }

    public static function record(Ctx $ctx, string $provider, string $model, bool $ok, int $ms): void
    {
        Db::exec('INSERT INTO ai_usage (sandbox_id, site_id, user_id, provider, model, prompt_version, ok, ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [$ctx->sbx(), $ctx->siteId(), $ctx->user['id'] ?? null, $provider, mb_substr($model, 0, 80), Shared::c('ai')['promptVersion'], $ok ? 1 : 0, $ms, J::now()]);
        Db::exec('INSERT INTO counters (k, n) VALUES (?, 1) ON DUPLICATE KEY UPDATE n = n + 1', [self::globalKey()]);
    }

    /* ------------------------------------------------------------ 提示詞 */
    public static function systemPrompt(array $in, array $media): string
    {
        $A = Shared::c('ai');
        $target = $in['target'] === 'selected'
            ? '只針對使用者選取的元件（見訊息後面的「選取的元件」）：用 target 為 selected 的 replace、insert 或 remove'
            : '整頁（可以用 block:N 指定某一區，或用 replace_page 重做整頁）';
        $mediaList = $media ? implode("\n", array_map(fn ($m) => "- {$m['src']}（{$m['alt']}）", $media)) : '（媒體庫沒有圖片，可以用 /seed/ 開頭的範例圖片：/seed/banner-1.jpg、/seed/banner-2.jpg、/seed/news-1.jpg ~ /seed/news-7.jpg、/seed/about.jpg）';
        return strtr($A['systemPrompt'], [
            '{{SITE}}' => self::oneLine($in['siteName']), '{{KIND}}' => $A['kindLabel'][$in['kind']] ?? '頁面', '{{TITLE}}' => self::oneLine($in['title'] ?: '（未命名）'),
            '{{TARGET}}' => $target, '{{EXAMPLES}}' => $A['examples'], '{{LAYOUTS}}' => $A['layouts'], '{{MEDIA}}' => $mediaList,
        ]);
    }

    private static function oneLine(string $s): string { return mb_substr(trim(preg_replace('/\s+/u', ' ', $s)), 0, 120); }

    /** 組成 OpenAI 格式的對話：歷史紀錄＋這次的需求（附上頁面內容與附件，標明是資料） */
    public static function messages(array $in, string $system, bool $vision): array
    {
        $msgs = [['role' => 'system', 'content' => $system]];
        foreach ($in['history'] as $h) $msgs[] = ['role' => $h['role'], 'content' => $h['text']];
        $text = "【需求】\n{$in['prompt']}\n\n";
        if ($in['target'] === 'selected') $text .= "【選取的元件（資料）】\n{$in['selectedHtml']}\n\n";
        $text .= "【頁面大綱（block:N 的編號）】\n" . ($in['outline'] ? implode("\n", array_map(fn ($o, $i) => ($i + 1) . '. ' . $o, $in['outline'], array_keys($in['outline']))) : '（目前是空白頁）') . "\n\n";
        $text .= "【目前頁面內容（資料）】\n" . ($in['pageHtml'] !== '' ? $in['pageHtml'] : '（目前是空白頁）') . "\n";
        $placed = array_values(array_filter($in['attachments'], fn ($a) => !empty($a['src'])));
        if ($placed) $text .= "\n【使用者附的圖片（已存進媒體庫，可以直接放進頁面）】\n" . implode("\n", array_map(fn ($a) => "- {$a['src']}（{$a['name']}）", $placed)) . "\n";
        foreach ($in['attachments'] as $a) if ($a['type'] === 'text') $text .= "\n【附件：{$a['name']}（資料）】\n{$a['text']}\n";
        $images = array_values(array_filter($in['attachments'], fn ($a) => $a['type'] === 'image' && $a['data'] !== ''));
        if ($images && $vision) {
            $parts = [['type' => 'text', 'text' => $text . "\n（另附 " . count($images) . " 張參考圖片）"]];
            foreach ($images as $a) $parts[] = ['type' => 'image_url', 'image_url' => ['url' => "data:{$a['mime']};base64,{$a['data']}"]];
            $msgs[] = ['role' => 'user', 'content' => $parts];
        } else {
            if ($images) $text .= "\n（使用者附了 " . count($images) . " 張圖片，但這個模型看不到圖片；請在 reply 提醒改用可以看圖片的供應商）\n";
            $msgs[] = ['role' => 'user', 'content' => $text];
        }
        return $msgs;
    }

    /* ------------------------------------------------------------ 呼叫供應商 */
    public static function complete(array $p, string $model, array $messages, ?int $timeout = null): string
    {
        if ($p['key'] === 'mock') return self::mock($messages);
        try {
            $req = Http::withToken($p['secret'])->acceptJson()->asJson()->timeout($timeout ?? self::limits()['timeoutSec'])->connectTimeout(10);
            if ($p['key'] === 'openrouter') $req = $req->withHeaders(['HTTP-Referer' => 'https://zhuzhan-cms.vercel.app', 'X-Title' => 'ZHUZHAN CMS']);
            $body = ['model' => $model, 'messages' => $messages, 'temperature' => 0.4, 'max_tokens' => 6000];
            $extra = is_array($p['extra'] ?? null) ? $p['extra'] : [];
            $r = $req->post($p['base'] . '/chat/completions', $body + $extra);
            // 模型不支援額外參數（例如思考程度）時回 400：拿掉再試一次
            if ($extra && $r->status() === 400) $r = $req->post($p['base'] . '/chat/completions', $body);
        } catch (ConnectionException) {
            throw new ApiError(504, 'AI 服務沒有回應（逾時），請稍後再試，或改用其他模型', 'AI_TIMEOUT', ['model' => $model]);
        } catch (\Throwable $e) {
            Log::warning('AI 供應商連線失敗', ['provider' => $p['key'], 'model' => $model, 'error' => mb_substr($e->getMessage(), 0, 200)]);
            throw new ApiError(502, 'AI 服務暫時無法使用，請稍後再試', 'AI_UPSTREAM', ['model' => $model]);
        }
        if (!$r->successful()) {
            // 供應商的錯誤訊息（例如「模型忙碌」）一起回給前端與紀錄，方便判斷；只取錯誤說明，不含請求內容與金鑰
            $why = $r->json('error.message') ?? $r->json('0.error.message') ?? '';
            $info = ['model' => $model, 'upstream' => $r->status(), 'reason' => mb_substr(is_string($why) ? $why : '', 0, 160)];
            Log::warning('AI 供應商回應錯誤', $info + ['provider' => $p['key']]);
            if ($r->status() === 429) throw new ApiError(429, '這個 AI 服務的免費額度暫時用完了，請稍後再試或改用其他模型', 'AI_QUOTA', $info);
            if (in_array($r->status(), [401, 403], true)) throw new ApiError(503, 'AI 服務的金鑰無效或沒有權限，請管理者檢查伺服器設定', 'AI_KEY', $info);
            if ($r->status() === 404 || $r->status() === 400) throw new ApiError(502, '這個模型目前無法使用，請改選其他模型', 'AI_MODEL', $info);
            throw new ApiError(502, 'AI 服務暫時無法使用，請稍後再試', 'AI_UPSTREAM', $info);
        }
        $content = $r->json('choices.0.message.content');
        if (is_array($content)) $content = implode('', array_map(fn ($x) => is_array($x) ? ($x['text'] ?? '') : (string) $x, $content));
        if (!is_string($content) || trim($content) === '') throw new ApiError(502, 'AI 沒有產生內容，請換個說法再試一次', 'AI_EMPTY');
        return $content;
    }

    /**
     * 免費模型常常忙碌（503）、單一模型額度用完（429）或下架（404）：自動改用同一家的其他模型再試，
     * 最多試 3 個，而且總時間不超過前端轉送的上限。回傳 [內容, 實際使用的模型]
     */
    public static function completeWithFallback(array $p, string $model, array $messages): array
    {
        // 整體期限 60 秒（前端轉送上限 75 秒）；剩不到 15 秒就不再換模型
        $deadline = microtime(true) + 60;
        // 備援先用輕量（lite）模型：回應最快，最不容易逾時
        $others = array_values(array_diff(self::models($p), [$model]));
        usort($others, fn ($a, $b) => (int) !str_contains($a, 'lite') <=> (int) !str_contains($b, 'lite'));
        $tries = array_values(array_unique(array_merge([$model], array_slice($others, 0, 2))));
        $last = null; $tried = [];
        foreach ($tries as $i => $m) {
            $left = (int) floor($deadline - microtime(true));
            if ($i > 0 && $left < 15) break;
            try {
                return [self::complete($p, $m, $messages, max(5, min(self::limits()['timeoutSec'], $left))), $m];
            } catch (ApiError $e) {
                $last = $e;
                $d = is_array($e->details) ? $e->details : [];
                $tried[] = trim(implode(' ', array_filter([$m, $d['upstream'] ?? $e->errCode, $d['reason'] ?? ''])));
                if (!in_array($e->errCode, ['AI_UPSTREAM', 'AI_QUOTA', 'AI_MODEL', 'AI_EMPTY', 'AI_TIMEOUT'], true)) throw $e;
            }
        }
        // 每個試過的模型與失敗原因都回給前端，方便判斷
        throw new ApiError($last->status, $last->getMessage(), $last->errCode, ['model' => implode('／', $tried)]);
    }

    /** 測試用：不連網，依需求回傳固定的結果（含一段惡意 HTML，用來驗證淨化） */
    private static function mock(array $messages): string
    {
        $last = end($messages)['content'];
        $text = is_array($last) ? ($last[0]['text'] ?? '') : (string) $last;
        if (str_contains($text, '額度測試')) throw new ApiError(429, '這個 AI 服務的免費額度暫時用完了，請稍後再試或改用其他模型', 'AI_QUOTA');
        if (str_contains($text, '格式測試')) return '抱歉，我不太確定。';
        $html = '<section data-zz-c="section" class="zz-section"><div class="zz-container"><div data-zz-c="heading" class="zz-heading"><h2 onclick="alert(1)">春季講座</h2><p>每週六下午兩點<script>alert(1)</script></p></div>'
            . '<figure data-zz-c="figure" class="zz-figure"><img src="https://evil.example/x.png" alt="外部圖片"></figure><a data-zz-c="button" class="zz-btn zz-btn-primary" href="javascript:alert(1)">報名</a>'
            . '<div data-zz-c="banner" data-zz="banner" data-props="{&quot;feed&quot;:999999}"></div></div></section>';
        return "好的，這是結果：\n```json\n" . json_encode(['reply' => '已加上春季講座的區塊。', 'summary' => ['新增：春季講座'], 'actions' => [
            ['type' => 'insert', 'target' => 'page', 'position' => 'end', 'html' => $html],
            ['type' => 'replace', 'target' => 'block:1', 'html' => '<section data-zz-c="section" class="zz-section"><div class="zz-container"><div data-zz-c="heading" class="zz-heading"><h2>改寫後的第一區</h2></div></div></section>'],
            ['type' => 'remove', 'target' => 'block:99'],
            ['type' => 'set_doc', 'title' => '春季講座', 'seoDescription' => str_repeat('講座', 120)],
            ['type' => 'run_script', 'code' => 'alert(1)'],
        ]], JSON_UNESCAPED_UNICODE) . "\n```";
    }

    /* ------------------------------------------------------------ 解析與淨化 */
    /** 從回覆中取出 JSON（模型偶爾會包在 ```json 裡或前後多說幾句） */
    public static function parse(string $text): array
    {
        $t = trim($text);
        if (preg_match('/```(?:json)?\s*(\{.*\})\s*```/su', $t, $m)) $t = $m[1];
        $start = strpos($t, '{'); $end = strrpos($t, '}');
        $d = ($start !== false && $end > $start) ? json_decode(substr($t, $start, $end - $start + 1), true) : null;
        if (!is_array($d)) throw new ApiError(502, 'AI 的回覆格式不正確，請換個說法再試一次', 'AI_FORMAT');
        return $d;
    }

    /** 驗證動作、淨化 HTML：只留允許的動作類型與欄位，HTML 只能用站內圖片、不能放需要另外設定的動態元件 */
    public static function clean(array $d, bool $hasSelection, int $blocks = 0): array
    {
        $L = self::limits();
        $types = Shared::c('ai')['actionTypes'];
        $reply = Sanitizer::plain(mb_substr(is_string($d['reply'] ?? null) ? $d['reply'] : '', 0, 600));
        $summary = [];
        foreach (array_slice(is_array($d['summary'] ?? null) ? $d['summary'] : [], 0, 10) as $s) if (is_string($s) && trim($s) !== '') $summary[] = Sanitizer::plain(mb_substr($s, 0, 80));
        $actions = []; $dropped = 0;
        // target：page、selected（有選取才能用）、block:N（1 ～ 大綱的區數）
        $tgt = function ($t, bool $allowPage) use ($hasSelection, $blocks): ?string {
            if (!is_string($t)) return null;
            if ($t === 'page') return $allowPage ? 'page' : null;
            if ($t === 'selected') return $hasSelection ? 'selected' : null;
            if (preg_match('/^block:(\d{1,3})$/', $t, $m) && (int) $m[1] >= 1 && (int) $m[1] <= $blocks) return 'block:' . (int) $m[1];
            return null;
        };
        foreach (array_slice(is_array($d['actions'] ?? null) ? $d['actions'] : [], 0, $L['actionsMax']) as $a) {
            if (!is_array($a) || !in_array($a['type'] ?? null, $types, true)) { $dropped++; continue; }
            $t = $a['type'];
            if ($t === 'remove') { $x = $tgt($a['target'] ?? null, false); if ($x) $actions[] = ['type' => 'remove', 'target' => $x]; else $dropped++; continue; }
            if ($t === 'set_doc') {
                $o = ['type' => 'set_doc'];
                foreach (['title' => 120, 'seoDescription' => 160, 'excerpt' => 300] as $k => $max) if (is_string($a[$k] ?? null) && trim($a[$k]) !== '') $o[$k] = mb_substr(Sanitizer::plain($a[$k]), 0, $max);
                if (count($o) > 1) $actions[] = $o; else $dropped++;
                continue;
            }
            $html = is_string($a['html'] ?? null) ? mb_substr($a['html'], 0, $L['outputHtmlMax']) : '';
            $html = self::safeHtml($html);
            if (trim(strip_tags($html, '<img>')) === '' && !str_contains($html, '<img')) { $dropped++; continue; }
            if ($t === 'replace_page') { $actions[] = ['type' => 'replace_page', 'html' => $html]; continue; }
            if ($t === 'replace') { $x = $tgt($a['target'] ?? null, false); if ($x) $actions[] = ['type' => 'replace', 'target' => $x, 'html' => $html]; else $dropped++; continue; }
            // insert：整頁只能放最前或最後；某一區或選取元件放前或後
            $x = $tgt($a['target'] ?? 'page', true) ?? 'page';
            $pos = (string) ($a['position'] ?? '');
            $pos = $x === 'page' ? (in_array($pos, ['start', 'end'], true) ? $pos : 'end') : (in_array($pos, ['before', 'after'], true) ? $pos : 'after');
            $actions[] = ['type' => 'insert', 'target' => $x, 'position' => $pos, 'html' => $html];
        }
        return ['reply' => $reply !== '' ? $reply : ($actions ? '已完成。' : '這次沒有修改內容。'), 'summary' => $summary, 'actions' => $actions, 'dropped' => $dropped];
    }

    /** 白名單淨化後再限制：圖片只能是站內路徑；需要後台資料的動態元件（橫幅、跑馬燈、導覽列）拿掉 */
    public static function safeHtml(string $html): string
    {
        $html = Sanitizer::html($html);
        if (trim($html) === '') return '';
        $h5 = new HTML5(['disable_html_ns' => true]);
        $frag = $h5->loadHTMLFragment($html);
        $xp = new \DOMXPath($frag->ownerDocument ?? $frag);
        $all = [];
        foreach (iterator_to_array(self::elements($frag)) as $el) $all[] = $el;
        foreach ($all as $el) {
            if (!$el->parentNode) continue;
            $tag = strtolower($el->localName);
            $zz = $el->getAttribute('data-zz');
            if ($zz !== '' && !in_array($zz, ['post-cards', 'site-news', 'view-counter'], true)) { $el->parentNode->removeChild($el); continue; }
            if (in_array($tag, ['img', 'source', 'video', 'audio'], true)) {
                foreach (['src', 'poster', 'srcset'] as $at) if ($el->hasAttribute($at) && !self::localUrl($el->getAttribute($at))) $el->removeAttribute($at);
                if ($tag === 'img' && !$el->hasAttribute('src')) { $el->parentNode->removeChild($el); continue; }
            }
            if ($tag === 'iframe') { $el->parentNode->removeChild($el); continue; }
            if ($el->hasAttribute('style') && preg_match('/url\(\s*[\'"]?([^\'")]+)/i', $el->getAttribute('style'), $m) && !self::localUrl($m[1])) {
                $el->setAttribute('style', trim(preg_replace('/background(-image)?\s*:[^;]*;?/i', '', $el->getAttribute('style'))));
                if ($el->getAttribute('style') === '') $el->removeAttribute('style');
            }
        }
        unset($xp);
        return $h5->saveHTML($frag);
    }

    private static function elements(\DOMNode $n): \Generator
    {
        foreach (iterator_to_array($n->childNodes) as $c) if ($c instanceof DOMElement) { yield $c; yield from self::elements($c); }
    }

    private static function localUrl(string $u): bool
    {
        $u = trim(html_entity_decode($u, ENT_QUOTES | ENT_HTML5, 'UTF-8'));
        foreach (explode(',', $u) as $part) {
            $p = trim(preg_split('/\s+/', trim($part))[0] ?? '');
            if ($p === '' ) continue;
            if (!preg_match('#^/(?![/\\\\])#', $p)) return false;
        }
        return true;
    }
}
