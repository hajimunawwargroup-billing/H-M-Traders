import { handleAdminAgentHttpRequest } from '../server/adminAgent.js';

export default async function adminAgentHandler(request, response) {
  await handleAdminAgentHttpRequest(request, response);
}
