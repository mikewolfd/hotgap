const views = new Map([
  ['answer', {
    title: 'What if your pay changes?',
    purpose: 'See what you’d have when pay changes and after benefits renew.'
  }],
  ['review', {
    title: 'Check your starting point',
    purpose: 'Review the household and pay amounts before you compare.'
  }],
  ['workbench', {
    title: 'Explore changes in your pay',
    purpose: 'Try a pay amount on the chart and see how the dollars add up.'
  }]
]);
const requestedView = new URLSearchParams(location.search).get('view');
const view = views.has(requestedView) ? requestedView : 'answer';
const copy = views.get(view);
const workspace = document.querySelector('#layout');
const setup = document.querySelector('#setup');
const resultPanel = document.querySelector('#results');

document.body.dataset.view = view;
document.querySelector('#view-title').textContent = copy.title;
document.querySelector('#view-purpose').textContent = copy.purpose;
document.querySelector(`[data-view-choice="${view}"]`).setAttribute('aria-current', 'page');

if (view === 'review') {
  const panels = Array.from(setup.querySelectorAll('details'));
  panels[1].open = true;
  const reviewButton = setup.querySelector('button.primary');
  reviewButton.textContent = 'Review and compare';
  resultPanel.hidden = true;
  setup.addEventListener('submit', () => {
    resultPanel.hidden = false;
  });
} else {
  workspace.prepend(resultPanel);
  if (view === 'answer') {
    resultPanel.querySelector('#answer').after(resultPanel.querySelector('#explain'));
    setup.querySelector('details').open = false;
  } else {
    setup.querySelectorAll('details')[2].open = true;
  }
}
