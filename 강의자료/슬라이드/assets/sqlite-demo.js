// 실습 자료의 SQLite 사본을 메모리에 열고, 화면에 표시하는 SQL을 그대로 실행한다.
(() => {
  const queries = {
    rows: `SELECT geo_id AS 지역, numerator AS 건수,
       denominator AS 기대임신수, value AS 보고율
FROM observations
WHERE doc_id = 'DILI_PRE' AND page = 49
  AND indicator_id = 'ANC1' AND year = 2022
ORDER BY geo_id = 'DILI', obs_id;`,
    total: `SELECT SUM(numerator) AS 건수합,
       SUM(denominator) AS 기대임신수합,
       ROUND(100.0 * SUM(numerator)
         / SUM(denominator), 1) AS 재계산율
FROM observations
WHERE doc_id = 'DILI_PRE' AND page = 49
  AND indicator_id = 'ANC1' AND year = 2022
  AND geo_id <> 'DILI';`
  };
  const source = document.querySelector('#demo-query');
  const output = document.querySelector('#demo-rows');
  const notice = document.querySelector('#demo-status');
  let loading;
  function openDatabase() {
    return initSqlJs().then(SQL => {
      const bytes = Uint8Array.from(atob(window.classDatabase), c => c.charCodeAt(0));
      const db = new SQL.Database(bytes);
      db.run('PRAGMA query_only = ON');
      return db;
    });
  }
  document.querySelectorAll('[data-query]').forEach(button => {
    button.addEventListener('click', async () => {
      const key = button.dataset.query;
      source.textContent = queries[key];
      try {
        loading ??= openDatabase();
        const db = await loading;
        const [result] = db.exec(queries[key]);
        output.replaceChildren();
        const header = output.createTHead().insertRow();
        result.columns.forEach(name => header.appendChild(document.createElement('th')).textContent = name);
        const body = output.createTBody();
        result.values.forEach(values => {
          const row = body.insertRow();
          values.forEach(value => row.insertCell().textContent = value);
        });
        notice.textContent = key === 'rows'
          ? 'DILI는 보고서의 합계 행입니다. 보고율의 단위는 %입니다.'
          : '다섯 보건소의 건수를 합치면 108.9%입니다. 보고서의 합계 행은 113.4%입니다.';
      } catch (error) {
        loading = undefined;
        output.replaceChildren();
        notice.textContent = 'SQLite 조회 실패 · ' + error.message;
      }
    });
  });
  source.textContent = queries.rows;
})();
