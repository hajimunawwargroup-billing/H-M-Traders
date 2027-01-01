import { handleScanOrderSlipHttpRequest } from '../server/orderSlipScanner.js';

export default async function scanOrderSlipHandler(request, response) {
  await handleScanOrderSlipHttpRequest(request, response);
}
