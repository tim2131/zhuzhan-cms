<?php
namespace App\Support;

use DOMElement;
use DOMNode;
use Masterminds\HTML5;

/**
 * 內容淨化（ISO 27001 A.8.28 安全程式設計）：編輯器送來的 HTML、CSS 一律在伺服器端用白名單過濾。
 * - 移除 script、style、template、noscript 等元素（連同內容）與所有 on* 事件屬性
 * - 網址只允許 http(s)、mailto、tel 與站內相對路徑；img 另外允許 data:image（不含 SVG）；不允許 // 開頭
 * - iframe 只允許影片與地圖服務
 * - CSS 擋 @import、expression()、javascript:、-moz-binding、單獨的 behavior，url() 只允許安全的來源
 * 用 HTML5 標準解析器（masterminds/html5）解析，和瀏覽器看到的結構一致，避免解析差異造成的繞過。
 */
final class Sanitizer
{
    private const TAGS = [
        'section', 'article', 'header', 'footer', 'nav', 'aside', 'main', 'div', 'span', 'p', 'br', 'hr', 'wbr',
        'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'b', 'em', 'i', 'u', 's', 'small', 'mark', 'sub', 'sup', 'abbr', 'cite', 'q', 'time',
        'blockquote', 'pre', 'code', 'kbd', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
        'a', 'img', 'picture', 'source', 'figure', 'figcaption', 'video', 'audio', 'track', 'iframe',
        'table', 'caption', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
        'details', 'summary', 'button', 'form', 'label', 'input', 'select', 'option', 'svg', 'path', 'circle', 'rect', 'g', 'line', 'polyline', 'polygon',
    ];
    /** 連同內容一起移除 */
    private const DROP = ['script', 'style', 'template', 'noscript', 'textarea', 'title', 'object', 'embed', 'math', 'base', 'link', 'meta', 'frame', 'frameset', 'applet', 'xmp', 'plaintext', 'noembed', 'noframes', 'head'];
    private const COMMON = ['class', 'id', 'style', 'title', 'role', 'lang', 'dir', 'hidden', 'tabindex'];
    private const ATTRS = [
        'a' => ['href', 'target', 'rel', 'download', 'hreflang'],
        'img' => ['src', 'srcset', 'sizes', 'alt', 'width', 'height', 'loading', 'decoding'],
        'source' => ['src', 'srcset', 'sizes', 'type', 'media'],
        'video' => ['src', 'poster', 'controls', 'muted', 'loop', 'playsinline', 'preload', 'width', 'height'],
        'audio' => ['src', 'controls', 'preload', 'loop'],
        'track' => ['src', 'kind', 'srclang', 'label', 'default'],
        'iframe' => ['src', 'width', 'height', 'allow', 'allowfullscreen', 'loading', 'referrerpolicy'],
        'td' => ['colspan', 'rowspan', 'headers'], 'th' => ['colspan', 'rowspan', 'scope', 'headers'], 'col' => ['span'],
        'details' => ['open'], 'button' => ['type', 'name', 'value'], 'form' => ['action', 'method'], 'label' => ['for'],
        'input' => ['type', 'name', 'placeholder', 'value', 'required', 'autocomplete'], 'select' => ['name'], 'option' => ['value', 'selected'],
        'time' => ['datetime'], 'ol' => ['start', 'reversed', 'type'],
        'svg' => ['viewbox', 'xmlns', 'width', 'height', 'fill', 'stroke', 'stroke-width', 'aria-hidden', 'focusable'],
        'path' => ['d', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin'], 'circle' => ['cx', 'cy', 'r', 'fill', 'stroke'],
        'rect' => ['x', 'y', 'width', 'height', 'rx', 'fill', 'stroke'], 'g' => ['fill', 'stroke'], 'line' => ['x1', 'y1', 'x2', 'y2', 'stroke'],
        'polyline' => ['points', 'fill', 'stroke'], 'polygon' => ['points', 'fill', 'stroke'],
    ];
    private const URL_ATTRS = ['href', 'src', 'cite', 'action', 'poster', 'srcset', 'data', 'background', 'formaction'];
    private const IFRAME_HOSTS = ['www.youtube.com', 'www.youtube-nocookie.com', 'player.vimeo.com', 'www.google.com', 'maps.google.com'];

    public static function html(string $html): string
    {
        if (trim($html) === '') return '';
        $h5 = new HTML5(['disable_html_ns' => true]);
        $frag = $h5->loadHTMLFragment($html);
        self::walk($frag);
        return $h5->saveHTML($frag);
    }

    private static function walk(DOMNode $node): void
    {
        // 先複製子節點清單：處理時會增刪節點
        foreach (iterator_to_array($node->childNodes) as $child) {
            if ($child->nodeType === XML_COMMENT_NODE || $child->nodeType === XML_PI_NODE || $child->nodeType === XML_CDATA_SECTION_NODE) {
                $node->removeChild($child);
                continue;
            }
            if (!$child instanceof DOMElement) continue;
            $tag = strtolower($child->localName ?? $child->nodeName);
            if (in_array($tag, self::DROP, true)) { $node->removeChild($child); continue; }
            self::walk($child);
            if (!in_array($tag, self::TAGS, true)) {
                // 不允許的標籤：拿掉標籤、保留裡面（已淨化過的）內容
                while ($child->firstChild) $node->insertBefore($child->firstChild, $child);
                $node->removeChild($child);
                continue;
            }
            self::attrs($child, $tag);
        }
    }

    private static function attrs(DOMElement $el, string $tag): void
    {
        $allowed = array_merge(self::COMMON, self::ATTRS[$tag] ?? []);
        foreach (iterator_to_array($el->attributes) as $attr) {
            $name = strtolower($attr->nodeName);
            $value = $attr->nodeValue ?? '';
            $el->removeAttribute($attr->nodeName);
            $ok = in_array($name, $allowed, true) || preg_match('/^(data|aria)-[a-z0-9_.:-]+$/', $name);
            if (!$ok || str_starts_with($name, 'on')) continue;
            if ($name === 'style') {
                $value = trim(str_replace(['<', '>'], '', self::css($value)));
                if ($value === '') continue;
            } elseif (in_array($name, self::URL_ATTRS, true)) {
                $value = $name === 'srcset' ? self::srcset($value, $tag) : self::url($value, $tag);
                if ($value === null) continue;
                if ($tag === 'iframe' && $name === 'src' && !self::iframeOk($value)) continue;
            }
            $el->setAttribute($name, $value);
        }
        // 另開視窗的連結補上 rel，避免被開啟的頁面操控原頁（reverse tabnabbing）
        if ($tag === 'a' && $el->getAttribute('target') === '_blank') $el->setAttribute('rel', 'noopener noreferrer');
    }

    /** 網址：允許的協定或相對路徑；不合格回傳 null（移除屬性） */
    private static function url(string $v, string $tag): ?string
    {
        // 和瀏覽器一樣先去掉控制字元與空白再判斷協定（防 java\tscript: 之類的繞過）
        $probe = preg_replace('/[\x00-\x20\x7f]+/', '', html_entity_decode($v, ENT_QUOTES | ENT_HTML5, 'UTF-8'));
        if (str_starts_with($probe, '//') || str_starts_with($probe, '\\\\') || str_starts_with($probe, '/\\')) return null;
        if (preg_match('/^([a-zA-Z][a-zA-Z0-9.+-]*):/', $probe, $m)) {
            $scheme = strtolower($m[1]);
            if ($tag === 'img' && $scheme === 'data') return preg_match('#^data:image/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$#i', $probe) ? $v : null;
            $schemes = $tag === 'source' ? ['http', 'https'] : ['http', 'https', 'mailto', 'tel'];
            return in_array($scheme, $schemes, true) ? $v : null;
        }
        return $v;
    }

    private static function srcset(string $v, string $tag): ?string
    {
        $out = [];
        foreach (explode(',', $v) as $part) {
            $part = trim($part);
            if ($part === '') continue;
            [$u] = preg_split('/\s+/', $part);
            if (self::url($u, $tag) !== null) $out[] = $part;
        }
        return $out ? implode(', ', $out) : null;
    }

    private static function iframeOk(string $v): bool
    {
        $p = parse_url($v);
        return is_array($p) && in_array(strtolower($p['scheme'] ?? ''), ['http', 'https'], true) && in_array(strtolower($p['host'] ?? ''), self::IFRAME_HOSTS, true);
    }

    public static function css(string $css): string
    {
        $out = mb_substr($css, 0, 100_000);
        foreach (['/@import/i', '/expression\s*\(/i', '/javascript\s*:/i', '/vbscript\s*:/i', '/-moz-binding/i', '/<\/?style/i', '/<!--|-->/'] as $re) $out = preg_replace($re, '', $out);
        // 單獨的 behavior 屬性（IE 的 HTC）；transition-behavior、scroll-behavior 不受影響
        $out = preg_replace('/(^|[;{\s])behavior\s*:/i', '$1', $out);
        // url() 只允許 http(s)、站內相對路徑、常見圖檔與字型檔名、data:image（非 SVG）
        return preg_replace_callback('/url\(\s*([\'"]?)(.*?)\1\s*\)/i', function ($m) {
            $u = trim($m[2]);
            if (preg_match('#^(https?:)?//#i', $u) || preg_match('#^/(?!/)#', $u) || preg_match('/^[\w.-]+\.(png|jpe?g|gif|webp|woff2?)$/i', $u)) return $m[0];
            if (preg_match('#^data:image/(png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$#i', $u)) return $m[0];
            return 'none';
        }, $out);
    }

    /** 純文字欄位（標題、摘要）：去掉所有標籤（script 等連內容一起），特殊字元跳脫 */
    public static function plain(string $s): string
    {
        if ($s === '') return '';
        $h5 = new HTML5(['disable_html_ns' => true]);
        $frag = $h5->loadHTMLFragment($s);
        $text = '';
        $collect = function (DOMNode $n) use (&$collect, &$text) {
            foreach ($n->childNodes as $c) {
                if ($c->nodeType === XML_TEXT_NODE) $text .= $c->nodeValue;
                elseif ($c instanceof DOMElement && !in_array(strtolower($c->localName ?? ''), self::DROP, true)) $collect($c);
            }
        };
        $collect($frag);
        return trim(str_replace(['&', '<', '>'], ['&amp;', '&lt;', '&gt;'], $text));
    }

    /** @param array{html?:string,css?:string}|null $b */
    public static function body(?array $b): array
    {
        return ['html' => self::html((string) ($b['html'] ?? '')), 'css' => self::css((string) ($b['css'] ?? ''))];
    }

    /** 內容是否有變（忽略空白差異與自我結束標籤寫法），決定要不要多存一個修訂版本 */
    public static function same(?array $a, ?array $b): bool
    {
        if (!$a || !$b) return false;
        return self::norm($a['html'] ?? '') === self::norm($b['html'] ?? '') && self::norm($a['css'] ?? '') === self::norm($b['css'] ?? '');
    }

    private static function norm(string $s): string
    {
        $s = preg_replace('/\s*\/>/', '>', $s);
        $s = preg_replace('#</(source|img|br|hr|input|col|track|wbr)>#i', '', $s);
        $s = preg_replace('/\s+/', ' ', $s);
        return trim(preg_replace('/>\s+</', '><', $s));
    }
}
