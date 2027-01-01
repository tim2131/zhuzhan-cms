<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

// 示範公告改成不會過期的寫法之後，已經建立的示範環境也一起換掉。只換一字不差的原文，自己改過的不動
return new class extends Migration
{
    private const TEXT = [
        '「海與光：港町當代藝術特展」12 月開幕' => '「海與光：港町當代藝術特展」正式開幕',
        '春節期間開館時間調整' => '連續假期開館時間調整',
        '除夕休館，初一至初五延長開放至晚上 8 點，週一照常開館。' => '連假期間延長開放至晚上 8 點，週一照常開館。',
        '春節期間：除夕休館，初一至初五延長開放至 20:00。' => '連續假期：延長開放至 20:00，週一照常開館。',
        '素描收藏展延長至明年 3 月底。' => '素描收藏展延長三個月。',
        '加開 3/15 晚場' => '加開一場晚場',
        '12/20 凌晨 0:00–4:00 暫停線上購票。' => '本週日凌晨 0:00–4:00 暫停線上購票。',
        '寒假期間客服時間調整' => '連假期間客服時間調整',
        '線上客服 1/20–2/10 改為上午 10 點到下午 4 點。' => '連假期間，線上客服改為上午 10 點到下午 4 點。',
        '內容規劃中，預計 2 月公開。' => '內容規劃中，近期公開。',
        '海與光：港町當代藝術特展　即日起至 4 月' => '海與光：港町當代藝術特展　即日起展出',
        'Lunar New Year: closed on New Year’s Eve, open until 8 pm on days 1–5.' => 'Long weekend: open until 8 pm, and on Monday as usual.',
        'Lunar New Year opening hours' => 'Long weekend opening hours',
        'Closed on New Year’s Eve, open until 20:00 on days one to five.' => 'Open until 20:00 over the long weekend, and on Monday as usual.',
        'Until April.' => 'Now on show.',
        '© 2026 港町' => '© 2027 港町',
        '© 2026 Harbor' => '© 2027 Harbor',
        'Sea and Light — until April' => 'Sea and Light — now on show',
    ];

    private const COLUMNS = [
        'contents' => ['title', 'excerpt', 'body', 'pending_body'],
        'revisions' => ['title', 'body'],
        'feed_items' => ['text', 'pre_text'],
        'templates' => ['body'],
    ];

    public function up(): void
    {
        // 一個欄位只掃一次：十幾組文字疊成一句 REPLACE，資料多的時候啟動才不會拖太久
        foreach (self::COLUMNS as $table => $cols) {
            foreach ($cols as $c) {
                [$set, $where, $in, $like] = [$c, [], [], []];
                foreach (self::TEXT as $old => $new) {
                    $set = "REPLACE({$set}, ?, ?)";
                    array_push($in, $old, $new);
                    $where[] = "{$c} LIKE ?";
                    $like[] = '%' . addcslashes($old, '%_\\') . '%';
                }
                DB::update("UPDATE {$table} SET {$c} = {$set} WHERE " . implode(' OR ', $where), [...$in, ...$like]);
            }
        }
    }

    public function down(): void {}
};
