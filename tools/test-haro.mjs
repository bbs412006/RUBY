import test from 'node:test';
import assert from 'node:assert/strict';
import { storyBody } from '../src/haro.js';

test('TRANS-AM bilingual prose preserves every translated segment without hidden metadata', () => {
    const raw = '<ta_source>1</ta_source><ta_zh>第一段<ta_inner>私密</ta_inner></ta_zh>' +
        '<ta_source>2</ta_source><ta_zh class="x">第二段</ta_zh><ta_record>摘要</ta_record>' +
        '<ta_graph_delta>{"content":"建图"}</ta_graph_delta><ta_choices>菜单</ta_choices>';
    assert.equal(storyBody(raw, ['ta_zh']), '第一段\n\n第二段');
    assert.equal(storyBody('<ta_zh>中文</ta_zh><ta_graph_delta>截断的块'), '中文');
    assert.equal(storyBody('普通原文<ta_npc_inner>未完的内心'), '普通原文');
    assert.equal(storyBody('<ta_zh>没有闭合'), '');
    assert.equal(storyBody('<!-- <ta_zh>伪造</ta_zh> --><game>正文</game>'), '正文');
    assert.equal(storyBody('普通原文'), '普通原文');
});
