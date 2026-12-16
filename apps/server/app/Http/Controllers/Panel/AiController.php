<?php
namespace App\Http\Controllers\Panel;

use App\Http\Controllers\Controller;
use App\Services\Ai;
use App\Services\Audit;
use App\Support\ApiError;
use App\Support\Db;
use App\Support\J;
use App\Support\V;

/** 編輯器的 AI 助手：目錄（可用的供應商與模型、用量）與產生內容 */
class AiController extends Controller
{
    public function catalog()
    {
        return Ai::catalog($this->ctx);
    }

    /** 最近 20 次 AI 使用紀錄（不含提示詞內容）：網站設定的「AI 助手」卡片顯示 */
    public function recent()
    {
        if (!$this->ctx->has('setting.web') && !$this->ctx->has('log.view')) throw ApiError::forbidden();
        $rows = Db::q('SELECT a.created_at, a.provider, a.model, a.prompt_version, a.ok, a.ms, u.name FROM ai_usage a LEFT JOIN users u ON u.id = a.user_id WHERE a.site_id = ? ORDER BY a.id DESC LIMIT 20', [$this->ctx->siteId()]);
        return ['items' => array_map(fn ($r) => ['at' => J::iso($r['created_at']), 'user' => $r['name'] ?? '已刪除的使用者', 'provider' => $r['provider'], 'model' => $r['model'], 'promptVersion' => $r['prompt_version'], 'ok' => (bool) $r['ok'], 'ms' => (int) $r['ms']], $rows)];
    }

    /** 排隊與產生進度（前端每秒查一次）：只看得到自己沙盒的項目 */
    public function job(string $id)
    {
        if (!Ai::validJobId($id)) throw ApiError::notFound('找不到這次的 AI 請求');
        return Ai::jobStatus($this->ctx, $id) ?? throw ApiError::notFound('找不到這次的 AI 請求');
    }

    public function assist()
    {
        $ctx = $this->ctx;
        if (!Ai::canUse($ctx)) throw ApiError::forbidden();
        if (empty($ctx->site['settings']['web']['ai']['enabled'])) throw new ApiError(403, '這個站台沒有開啟 AI 助手，請到「網站設定」開啟', 'AI_DISABLED');
        $L = Ai::limits();
        $data = $this->in();
        $v = V::of($data);
        $providers = Ai::providers();
        $pk = is_string($data['provider'] ?? null) ? $data['provider'] : '';
        if (!isset($providers[$pk])) $v->fail('provider', $providers ? '請選擇 AI 供應商' : '伺服器還沒有設定任何 AI 供應商的金鑰');
        $model = is_string($data['model'] ?? null) ? trim($data['model']) : '';
        if (isset($providers[$pk]) && !in_array($model, Ai::models($providers[$pk]), true)) $v->fail('model', '請選擇清單裡的模型');
        $prompt = $v->text('prompt', $L['promptMax'], '需求', true, '請輸入需求');
        $kind = $v->enum('kind', ['page', 'post', 'template', 'header', 'footer'], true);
        $title = $v->text('title', 120, '標題', false, null, '');
        $target = $v->enum('target', ['page', 'selected'], true);
        $pageHtml = is_string($data['pageHtml'] ?? null) ? mb_substr($data['pageHtml'], 0, $L['pageHtmlMax']) : '';
        $selectedHtml = is_string($data['selectedHtml'] ?? null) ? mb_substr($data['selectedHtml'], 0, $L['selectedHtmlMax']) : '';
        if ($target === 'selected' && trim($selectedHtml) === '') $v->fail('selectedHtml', '請先在畫布上選取一個元件');
        // 附件：圖片（PNG、JPEG、WebP，依檔案內容判斷）或純文字
        $atts = [];
        $raw = is_array($data['attachments'] ?? null) ? $data['attachments'] : [];
        if (count($raw) > $L['attachMax']) $v->fail('attachments', "附件最多 {$L['attachMax']} 個");
        $textBudget = $L['textMaxChars'];
        foreach (array_slice($raw, 0, $L['attachMax']) as $i => $a) {
            if (!is_array($a)) { $v->fail('attachments', '附件格式不正確'); continue; }
            if (($a['type'] ?? '') === 'image') {
                $b64 = is_string($a['data'] ?? null) ? preg_replace('/\s+/', '', $a['data']) : '';
                $bin = $b64 !== '' && strlen($b64) <= intdiv($L['imageMaxBytes'] * 4, 3) + 8 ? base64_decode($b64, true) : false;
                $mime = $bin === false ? null : (str_starts_with($bin, "\x89PNG\r\n\x1a\n") ? 'image/png' : (str_starts_with($bin, "\xFF\xD8\xFF") ? 'image/jpeg' : (substr($bin, 0, 4) === 'RIFF' && substr($bin, 8, 4) === 'WEBP' ? 'image/webp' : null)));
                if (!$mime) { $v->fail('attachments', '圖片只接受 PNG、JPEG、WebP，且每張不超過 ' . round($L['imageMaxBytes'] / 1e6, 1) . ' MB'); continue; }
                $atts[] = ['type' => 'image', 'mime' => $mime, 'data' => base64_encode($bin)];
            } elseif (($a['type'] ?? '') === 'media') {
                // 已經存進媒體庫的附件圖片：只能用這個站台的圖片；給 AI 看圖片，也讓它可以把網址放進頁面
                $mid = filter_var($a['mediaId'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
                $m = $mid ? Db::one("SELECT id, name, mime, size, data FROM media WHERE id = ? AND site_id = ? AND mime IN ('image/jpeg', 'image/png', 'image/webp')", [$mid, $ctx->siteId()]) : null;
                if (!$m || $m['data'] === null) { $v->fail('attachments', '附件圖片已被刪除，請重新附加'); continue; }
                $atts[] = ['type' => 'image', 'mime' => $m['mime'], 'data' => (int) $m['size'] <= $L['imageMaxBytes'] * 2 ? base64_encode($m['data']) : '', 'src' => "/api/media/{$m['id']}/file", 'name' => mb_substr($m['name'], 0, 60)];
            } elseif (($a['type'] ?? '') === 'text') {
                $name = mb_substr(preg_replace('/[\x00-\x1f\/\\\\]/u', '', (string) ($a['name'] ?? '附件')), 0, 100) ?: '附件';
                $text = is_string($a['text'] ?? null) ? mb_substr($a['text'], 0, max(0, $textBudget)) : '';
                $textBudget -= mb_strlen($text);
                if ($text !== '') $atts[] = ['type' => 'text', 'name' => $name, 'text' => $text];
            } else $v->fail('attachments', '附件格式不正確');
        }
        $outline = [];
        foreach (array_slice(is_array($data['outline'] ?? null) ? $data['outline'] : [], 0, 60) as $o) $outline[] = is_string($o) ? mb_substr(preg_replace('/\s+/u', ' ', $o), 0, 120) : '';
        $history = [];
        foreach (array_slice(is_array($data['history'] ?? null) ? $data['history'] : [], -$L['historyMax']) as $h) {
            if (is_array($h) && in_array($h['role'] ?? '', ['user', 'assistant'], true) && is_string($h['text'] ?? null) && trim($h['text']) !== '') $history[] = ['role' => $h['role'], 'text' => mb_substr($h['text'], 0, 1000)];
        }
        $v->done();
        Ai::checkQuota($ctx);

        $p = $providers[$pk];
        // 免費模型可能要想很久：這個請求放寬執行時間（其他 API 維持 php.ini 的 30 秒）
        @set_time_limit(100);
        $deadline = microtime(true) + $L['requestSec'];
        // 排隊：同時產生的人數有上限，前端用 jobId 輪詢顯示排隊與進度
        $job = Ai::jobCreate($ctx, $data['jobId'] ?? null);
        $lock = Ai::jobAcquire($job, $L['queueWaitSec']);
        $sid = $ctx->siteId();
        $media = array_map(fn ($m) => ['src' => "/api/media/{$m['id']}/file", 'alt' => mb_substr(preg_replace('/\s+/u', ' ', (string) ($m['alt'] ?: $m['name'])), 0, 60)],
            Db::q("SELECT id, name, alt FROM media WHERE site_id = ? AND mime LIKE 'image/%' ORDER BY id DESC LIMIT 24", [$sid]));
        $in = ['prompt' => $prompt, 'kind' => $kind, 'title' => (string) $title, 'target' => $target, 'pageHtml' => $pageHtml, 'selectedHtml' => $selectedHtml, 'attachments' => $atts, 'history' => $history, 'outline' => $outline, 'siteName' => $ctx->site['name']];
        $t0 = microtime(true);
        try {
            [$text, $model] = Ai::completeWithFallback($p, $model, Ai::messages($in, Ai::systemPrompt($in, $media), (bool) $p['vision']), $deadline,
                fn (int $chars, string $m) => Ai::jobProgress($job, $chars, $m));
            $out = Ai::clean(Ai::parse($text), $target === 'selected', count($outline));
        } catch (ApiError $e) {
            Ai::record($ctx, $pk, $model, false, (int) ((microtime(true) - $t0) * 1000));
            throw $e;
        } finally {
            $lock->release();
            Ai::jobDone($job);
        }
        $ms = (int) ((microtime(true) - $t0) * 1000);
        Ai::record($ctx, $pk, $model, true, $ms);
        Audit::log('other', 'AI 助手產生內容', mb_substr((string) $title, 0, 60), ['provider' => $pk, 'model' => $model, 'actions' => count($out['actions']), 'ms' => $ms]);
        return $out + ['provider' => $pk, 'model' => $model, 'usage' => Ai::usage($ctx)];
    }
}
