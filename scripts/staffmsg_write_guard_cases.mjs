/** staffmsg_write_guard --selftest 的红/绿夹具（拆出守 300 行门禁）。 */

export const SELFTEST_CASES = [
  {
    name: "单行 SET answered",
    src: [
      'sqlx::query("UPDATE staffmessages SET answered = 1 ',
      'WHERE id = $1")',
    ].join(""),
    want: 1,
  },
  {
    name: "小写 set 也拦",
    src: [
      'sqlx::query("update staffmessages set answered = 1 ',
      'where id = $1")',
    ].join(""),
    want: 1,
  },
  {
    name: "无 WHERE 的 UPDATE 也拦",
    src: 'sqlx::query("UPDATE staffmessages SET answered = 1")',
    want: 1,
  },
  {
    name: "跨行多列",
    src: [
      'sqlx::query("UPDATE staffmessages SET \\',
      " answered = 1, \\",
      " ticket_status = 2 \\",
      ' WHERE id = $1")',
    ].join("\n"),
    want: 2,
  },
  {
    name: "SET 里 ticket_status 在前",
    src: [
      '"UPDATE staffmessages SET ticket_status = $2, ',
      "answered = CASE WHEN $2 >= 2 THEN 1 ELSE 0 END ",
      'WHERE id = $1"',
    ].join(""),
    want: 2,
  },
  {
    name: "0582 alert_state 归档赋值也拦",
    src: [
      '"UPDATE staffmessages SET alert_state = 1 ',
      "WHERE id = ANY($1) AND permission IS NOT NULL ",
      'AND alert_state = 0"',
    ].join(""),
    want: 1,
  },
  {
    name: "只读 / WHERE 比较 / 署名列不算",
    src: [
      '"SELECT answered FROM staffmessages WHERE answered = 0 ',
      "AND ticket_status = 2; UPDATE x SET answered_by = NULL ",
      'WHERE id=$1; UPDATE x SET answer = $1 WHERE id=$2"',
    ].join(""),
    want: 0,
  },
  {
    name: "RHS CASE 内的比较不算赋值",
    src: [
      '"UPDATE staffmessages SET ticket_status = CASE WHEN ',
      "answered = 0 THEN 2 ELSE 3 END, priority = 1 ",
      'WHERE id = $1"',
    ].join(""),
    want: 1,
  },
  {
    name: "注释里的 SET 不算",
    src: [
      "// UPDATE staffmessages SET answered = 1 WHERE id = $1",
      "/* SET ticket_status = 2 */",
      "fn x() {}",
    ].join("\n"),
    want: 0,
  },
  {
    name: "cfg(test) 内的 SQL 不算",
    src: [
      "fn prod() {}",
      "#[cfg(test)]",
      "mod tests {",
      "  const SQL: &str =",
      '    "UPDATE staffmessages SET answered = 1 WHERE id = $1";',
      "}",
    ].join("\n"),
    want: 0,
  },
];
