(() => {
  const examples = window.PORTFOLIO_REPLAYS;
  const questions = document.getElementById('question-list');
  const replay = document.getElementById('replay');

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function tableFor({ columns, rows }) {
    const table = element('table', undefined, 'replay-data');
    table.setAttribute('aria-label', 'MySQL 查询结果');
    const header = table.createTHead().insertRow();
    for (const title of columns) {
      const cell = element('th', title);
      cell.scope = 'col';
      header.appendChild(cell);
    }
    const body = table.createTBody();
    for (const row of rows) {
      const cells = body.insertRow();
      for (const value of row) cells.insertCell().textContent = value;
    }
    return table;
  }

  if (!Array.isArray(examples) || examples.length === 0) {
    replay.textContent = '回放数据未载入。85 号视频的真实联调可查看页面上方的摘要。';
    return;
  }

  function showExample(index) {
    const example = examples[index];
    for (const [position, button] of buttons.entries()) {
      button.setAttribute('aria-pressed', String(position === index));
    }
    const metadata = element('div', undefined, 'replay-meta');
    metadata.append(
      element('span', example.evidence, 'replay-status'),
      element('span', example.source, 'replay-source'),
    );
    const code = element('pre', undefined, 'route-code');
    code.appendChild(element('code', JSON.stringify(example.route)));
    replay.replaceChildren(
      metadata,
      element('p', example.answer, 'replay-answer'),
      tableFor(example),
      element('h4', '工具和参数', 'route-heading'),
      code,
    );
  }

  const buttons = examples.map((example, index) => {
    const button = element('button', example.question);
    button.type = 'button';
    button.setAttribute('aria-controls', 'replay');
    button.addEventListener('click', () => showExample(index));
    questions.appendChild(button);
    return button;
  });
  showExample(0);
})();
