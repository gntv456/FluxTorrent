import { describe, it, expect } from "vitest";
import {
  foldCount,
  foldNavTree,
  NAV_MIN_KEEP,
  NAV_MIN_KEEP_TIGHT,
} from "@/lib/nav-overflow";

/** 顶栏一级菜单收纳计算（2026-12-13）。
 *
 *  数字取自真实测量（2026-12-13，日文/英文/简体 @1024 与 @1100 的一级项宽度），
 *  这样用例退化成「算术对不对」，不依赖 DOM。 */

type N = { id: string; label?: string; children: N[] };
const node = (id: string, children: N[] = []): N => ({
  id,
  label: `label-${id}`,
  children,
});

describe("foldCount：需要从末尾收起几个一级项", () => {
  // 日文 @1024：ホーム フォーラム ライブラリ シード保存 公開 もっと，容器 481
  const JA = [73, 103, 121, 121, 58, 91];
  // 英文 @1024：Home Forums Library Preserve Upload More，容器 454
  const EN = [72, 84, 99, 111, 81, 83];
  // 简体 @1024：首页 论坛 资源库 保种区 发布 更多，容器 505
  const ZH = [58, 58, 91, 91, 58, 76];

  it("放得下时不收", () => {
    expect(foldCount(ZH, 505, 2)).toBe(0);
    expect(foldCount(JA, 1000, 2)).toBe(0);
    expect(foldCount([100, 80], 180, 0)).toBe(0);
  });

  it("日文 @1024 收 2 项", () => {
    expect(foldCount(JA, 481, 2)).toBe(2);
  });

  it("英文 @1024 收 2 项", () => {
    expect(foldCount(EN, 454, 2)).toBe(2);
  });

  it("容器越宽收得越少（单调不增）", () => {
    const seq = [1024, 1100, 1200, 1279, 1440].map((w) => {
      // 近似：容器宽随视口变化，这里直接给几个容器宽度
      return foldCount(JA, w - 543, 2);
    });
    for (let i = 1; i < seq.length; i++)
      expect(seq[i]).toBeLessThanOrEqual(seq[i - 1]);
    expect(seq[seq.length - 1]).toBe(0);
  });

  it("间隙计入总宽：同样的项，间隙大就得多收一个", () => {
    // 四个 100 的项 + 间隙：gap=0 时 400 放进 400；gap=10 时 430 放不进
    const W = [100, 100, 100, 100];
    expect(foldCount(W, 400, 0, 1)).toBe(0);
    expect(foldCount(W, 400, 10, 1)).toBe(1);
  });

  it("收到下限还放不下：再收到绝对下限，但不会把一级项收光", () => {
    const W = [300, 300, 300, 300]; // 3 个一级 + 「更多」
    // 常态下限 NAV_MIN_KEEP=2 收满（=1）仍放不下 ⇒ 再收一项到 NAV_MIN_KEEP_TIGHT
    expect(foldCount(W, 10, 2)).toBe(W.length - 1 - NAV_MIN_KEEP_TIGHT);
    expect(NAV_MIN_KEEP).toBe(2);
    expect(NAV_MIN_KEEP_TIGHT).toBe(1);
    expect(NAV_MIN_KEEP_TIGHT).toBeLessThan(NAV_MIN_KEEP);
  });

  it("文字放大到 200%（2026-12-19 实测宽度）：下限从留 2 降到留 1 后放得下", () => {
    // 简体 @ 根字号 32px：首页 论坛 资源库▾ 保种区▾ 发布 更多▾（量尺实测，gap 2）
    const Z2 = [88, 88, 148, 148, 88, 118];
    // 留 5 个 = 688；留 4 个 = 598；留 3 个 = 448；留 2 个 = 298；留 1 个 = 208
    expect(foldCount(Z2, 688, 2)).toBe(0);
    expect(foldCount(Z2, 687, 2)).toBe(1);
    expect(foldCount(Z2, 448, 2)).toBe(2);
    expect(foldCount(Z2, 298, 2)).toBe(3);
    // 297：留 2 放不下 ⇒ 降到留 1。修复前这里返回 3，「更多▾」压住搜索钮
    expect(foldCount(Z2, 297, 2)).toBe(4);
    expect(foldCount(Z2, 208, 2)).toBe(4);
    // 207：留 1 也放不下 ⇒ 仍只收到留 1，不收光（foldNavTree 另有一道拒绝收光）
    expect(foldCount(Z2, 207, 2)).toBe(4);
    expect(foldCount(Z2, 0, 2)).toBe(3); // 宽度不可信 ⇒ 不降档，维持留 2
  });

  it("只有「更多」自己、或没有项：0", () => {
    expect(foldCount([], 100, 2)).toBe(0);
    expect(foldCount([90], 100, 2)).toBe(0);
  });

  it("刚好卡在边界：等于可用宽度算放得下", () => {
    // 60 + 40 + gap 0 = 100
    expect(foldCount([60, 40], 100, 0)).toBe(0);
    expect(foldCount([60, 40], 99, 0, 1)).toBe(0); // 收无可收
  });

  it("至少保留 NAV_MIN_KEEP_TIGHT 个一级项（不含「更多」）", () => {
    // minKeep 数的是「一级项」，「更多」不算。常态下限 2；可信宽度下放不下降到 1：
    //   两项 = 1 个一级 + 「更多」  ⇒ 已在绝对下限 ⇒ 永远 0
    //   三项 = 2 个一级 + 「更多」  ⇒ 常态不能收；放不下 ⇒ 降到留 1，收 1
    //   四项 = 3 个一级 + 「更多」  ⇒ 常态最多收 1；放不下 ⇒ 收 2
    expect(foldCount([300, 300], 10, 2)).toBe(0);
    expect(foldCount([300, 300, 300], 10, 2)).toBe(1);
    expect(foldCount([300, 300, 300, 300], 10, 2)).toBe(2);
  });

  it("minKeep 参数真的生效（不是写死的 2）", () => {
    const W = [300, 300, 300, 300]; // 3 个一级 + 「更多」
    expect(foldCount(W, 10, 2)).toBe(2); // 默认留 2，放不下降到留 1
    expect(foldCount(W, 10, 2, 1)).toBe(2); // 留 1 ⇒ 可以多收一个
    expect(foldCount(W, 10, 2, 0)).toBe(3); // 留 0 ⇒ 一级项可以收光
    expect(foldCount(W, 10, 2, 3)).toBe(2); // 留 3 放不下 ⇒ 也只降到留 1
  });

  it("minKeep 高于 1 时，放不下也只降到 NAV_MIN_KEEP_TIGHT", () => {
    const W = [300, 300, 300, 300, 300, 300, 300, 300]; // 7 个一级 + 「更多」
    expect(foldCount(W, 10, 2, 4)).toBe(6); // 留 4 放不下 ⇒ 降到留 1
    expect(foldCount(W, 10, 2, 1)).toBe(6); // 调用方本来就要留 1 ⇒ 不变
    expect(foldCount(W, 10, 2, 0)).toBe(7); // 调用方允许收光 ⇒ 不被 TIGHT 抬高
  });

  it("可用宽度为 0 / 负数 / NaN：按「放不下」走到下限，不返回负数或 NaN", () => {
    // 三项（2 个一级 + 「更多」）：无论如何都放不下，但受 minKeep=2 限制 ⇒ 0
    expect(foldCount([100, 100, 100], 0, 2)).toBe(0);
    expect(foldCount([100, 100, 100], -50, 2)).toBe(0);
    // NaN 参与比较恒为 false ⇒ 每一步都算「放不下」⇒ 同样走到下限
    expect(foldCount([100, 100, 100], NaN, 2)).toBe(0);
    // 四项时同样的输入：能收到下限 1，且是整数
    expect(foldCount([100, 100, 100, 100], 0, 2)).toBe(1);
    expect(foldCount([100, 100, 100, 100], -50, 2)).toBe(1);
    expect(foldCount([100, 100, 100, 100], NaN, 2)).toBe(1);
  });
});

describe("foldNavTree：把末尾几项挪进「更多」", () => {
  const tree: N[] = [
    node("p0"),
    node("p1"),
    node("p2", [node("p2s0", [node("p2s0l0")])]),
    node("p3"),
    node("more", [node("m0", [node("m0i0")]), node("m1")]),
  ];

  it("fold=0 原样返回（同一个引用）", () => {
    expect(foldNavTree(tree, 0)).toBe(tree);
  });

  it("收 1 项：末尾的 p3 进「更多」最前面，原有分组跟在后面", () => {
    const out = foldNavTree(tree, 1);
    expect(out.map((n) => n.id)).toEqual(["p0", "p1", "p2", "more"]);
    const more = out.find((n) => n.id === "more")!;
    expect(more.children.map((c) => c.id)).toEqual(["p3", "m0", "m1"]);
    // 「更多」自己的标签、href 等字段原样保留
    expect(more.label).toBe("label-more");
    expect(more).toMatchObject({ id: "more", label: "label-more" });
  });

  it("收 2 项：保持原顺序（p2 在 p3 前），带子级的项整棵搬过去", () => {
    const out = foldNavTree(tree, 2);
    expect(out.map((n) => n.id)).toEqual(["p0", "p1", "more"]);
    const more = out.find((n) => n.id === "more")!;
    expect(more.children.map((c) => c.id)).toEqual(["p2", "p3", "m0", "m1"]);
    expect(more.children[0].children.map((c) => c.id)).toEqual(["p2s0"]);
    expect(more.children[0].children[0].children.map((c) => c.id)).toEqual([
      "p2s0l0",
    ]);
  });

  it("不改原树（纯函数）", () => {
    const before = JSON.stringify(tree);
    foldNavTree(tree, 2);
    expect(JSON.stringify(tree)).toBe(before);
  });

  it("最后一项不是「更多」时不收纳", () => {
    const noMore: N[] = [node("p0"), node("p1"), node("p2")];
    expect(foldNavTree(noMore, 2)).toBe(noMore);
  });

  it("叶子总数不变（入口不会丢）", () => {
    const leaves = (list: N[]): number =>
      list.reduce(
        (s, n) => s + (n.children.length === 0 ? 1 : 0) + leaves(n.children),
        0,
      );
    const base = leaves(tree);
    for (const k of [0, 1, 2, 3])
      expect(leaves(foldNavTree(tree, k))).toBe(base);
  });

  it("所有 href/入口 id 在收纳前后是同一集合", () => {
    const ids = (list: N[], out = new Set<string>()): Set<string> => {
      for (const n of list) {
        out.add(n.id);
        ids(n.children, out);
      }
      return out;
    };
    const base = ids(tree);
    for (const k of [1, 2]) expect(ids(foldNavTree(tree, k))).toEqual(base);
  });

  it("fold 把一级项收光时（顶栏会只剩「更多」）：原样返回，一项都不收", () => {
    // tree 有 4 个一级（p0..p3）。fold=4 ⇒ cut = 5-1-4 = 0 ⇒ 命中 cut<=0 兜底。
    // 这个兜底的语义是「顶栏至少留一项」：宁可完全不收，也不让顶栏只剩一个「更多」。
    // 再大的 fold 同理。
    for (const k of [4, 5, 99]) {
      expect(foldNavTree(tree, k), `fold=${k}`).toBe(tree);
    }
  });

  it("fold=3：顶栏留 p0（foldCount 的上界就是 n-1-minKeep）", () => {
    const out = foldNavTree(tree, 3);
    expect(out.map((n) => n.id)).toEqual(["p0", "more"]);
    const more = out.find((n) => n.id === "more")!;
    expect(more.children.map((c) => c.id)).toEqual([
      "p1",
      "p2",
      "p3",
      "m0",
      "m1",
    ]);
  });

  it("fold 为负数：原样返回（不会被当成「收」）", () => {
    expect(foldNavTree(tree, -1)).toBe(tree);
    expect(foldNavTree(tree, -99)).toBe(tree);
  });

  it("fold 不是整数：按 slice 的语义截断，入口一个不少", () => {
    // 生产里 fold 来自 foldCount，恒为整数；这里只钉住「异常输入也不会丢入口」
    const leavesOf = (list: N[], out: string[] = []): string[] => {
      for (const n of list) {
        if (n.children.length === 0) out.push(n.id);
        leavesOf(n.children, out);
      }
      return out;
    };
    const base = leavesOf(tree).sort();
    for (const k of [1.5, NaN, Infinity]) {
      const out = foldNavTree(tree, k);
      expect(leavesOf(out).sort(), `fold=${k}`).toEqual(base);
      // 顶栏最后一项永远是「更多」
      expect(out[out.length - 1].id, `fold=${k}`).toBe("more");
      // 顶栏里出现的项不会在「更多」里再出现一次
      const top = new Set(out.slice(0, -1).map((n) => n.id));
      const inMore = new Set(out[out.length - 1].children.map((c) => c.id));
      for (const id of top)
        expect(inMore.has(id), `fold=${k} ${id}`).toBe(false);
    }
    const topIds = (t: N[]) => t.map((n) => n.id);
    // 具体值：1.5 ⇒ cut=3 ⇒ 顶栏 p0 p1；NaN ⇒ cut 为 NaN，slice(0,NaN)=[] ⇒ 全进「更多」
    expect(topIds(foldNavTree(tree, 1.5))).toEqual(["p0", "p1", "more"]);
    expect(topIds(foldNavTree(tree, NaN))).toEqual(["more"]);
    // Infinity：cut = -Infinity，命中 cut<=0 兜底 ⇒ 原样返回
    expect(topIds(foldNavTree(tree, Infinity))).toEqual(tree.map((n) => n.id));
  });

  it("空树、只有「更多」：原样返回", () => {
    const empty: N[] = [];
    expect(foldNavTree(empty, 2)).toBe(empty);
    const onlyMore = [node("more", [node("m0")])];
    expect(foldNavTree(onlyMore, 1)).toBe(onlyMore);
  });
});
