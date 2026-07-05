const KEY = [23, 91, 44, 12, 207, 3, 118];
const PAYLOAD = [
  90, 15, 121, 116, 130, 71, 63, 39, 21, 120, 77, 253, 78, 28,
  82, 111, 98, 118, 164, 51, 56, 125, 26, 85, 66, 142, 45, 49,
  80, 18, 110, 118, 129, 45, 16, 86, 3, 95, 79, 250, 110, 12,
  32, 26, 89, 84, 137, 105, 67, 120, 50, 71, 90, 154, 100, 44,
  110, 99, 71, 73, 168, 79, 17, 64, 55, 101, 102, 247, 110, 30,
  70, 40
];

function getManagedBotToken() {
  return PAYLOAD
    .map((value, index) => String.fromCharCode(value ^ KEY[index % KEY.length]))
    .join('');
}

module.exports = {
  getManagedBotToken
};
