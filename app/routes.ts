import {
  type RouteConfig,
  index,
  layout,
  route,
} from '@react-router/dev/routes'

export default [
  layout('App.tsx', [
    index('routes/AdvisoryDashboard.tsx'),
    route('new', 'routes/NewPage.tsx'),
    route('data/about', 'routes/AboutData.tsx'),
    route(':advisoryId/edit', 'routes/EditPage.tsx'),
    route(':advisoryId/versions', 'routes/AdvisoryVersions.tsx'),
    route(':advisoryId/versions/:versionId', 'routes/AdvisoryVersionView.tsx'),
  ]),
] satisfies RouteConfig
