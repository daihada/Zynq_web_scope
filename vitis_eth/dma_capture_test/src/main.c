#include "xil_printf.h"
#include "xil_io.h"
#include "xil_cache.h"
#include "sleep.h"
#include <stdint.h>

#define DMA_BASEADDR       0x40400000U

#define DMA_S2MM_DMACR     (DMA_BASEADDR + 0x30U)
#define DMA_S2MM_DMASR     (DMA_BASEADDR + 0x34U)
#define DMA_S2MM_DA        (DMA_BASEADDR + 0x48U)
#define DMA_S2MM_LENGTH    (DMA_BASEADDR + 0x58U)

#define DMA_CR_RUNSTOP     0x00000001U
#define DMA_CR_RESET       0x00000004U

#define DMA_SR_HALTED      0x00000001U
#define DMA_SR_IDLE        0x00000002U
#define DMA_SR_IOC_IRQ     0x00001000U
#define DMA_SR_ERR_IRQ     0x00004000U
#define DMA_SR_ERR_MASK    0x00004070U


#define CAPTURE_WORDS      1024U
#define CAPTURE_BYTES      (CAPTURE_WORDS * 4U)
#define CAPTURE_ADDR       0x01000000U

#define GPIO_BASEADDR      0x41200000U
#define GPIO2_DATA         (GPIO_BASEADDR + 0x08U)
#define GPIO2_TRI          (GPIO_BASEADDR + 0x0CU)

#define SOURCE_START       0x00000001U
#define SOURCE_WAVE_SEL    0x00000002U

static void dma_reset(void)
{
    Xil_Out32(DMA_S2MM_DMACR, DMA_CR_RESET);
    while (Xil_In32(DMA_S2MM_DMACR) & DMA_CR_RESET) {
    }
}

static int dma_capture_once(void)
{
    uint32_t status;
    uint32_t timeout = 10000000U;

    dma_reset();

    Xil_DCacheFlushRange(CAPTURE_ADDR, CAPTURE_BYTES);

    Xil_Out32(GPIO2_DATA, 0x00000000U);

    Xil_Out32(DMA_S2MM_DMACR, DMA_CR_RUNSTOP);
    Xil_Out32(DMA_S2MM_DA, CAPTURE_ADDR);
    Xil_Out32(DMA_S2MM_LENGTH, CAPTURE_BYTES);

    usleep(10);
    Xil_Out32(GPIO2_DATA, SOURCE_START);
    usleep(10);
    Xil_Out32(GPIO2_DATA, 0x00000000U);


    while (timeout--) {
        status = Xil_In32(DMA_S2MM_DMASR);

        if (status & DMA_SR_ERR_MASK) {
            xil_printf("DMA error, S2MM_DMASR = 0x%08lx\r\n", (unsigned long)status);
            return -1;
        }

        if ((status & DMA_SR_IDLE) && (status & DMA_SR_IOC_IRQ)) {
            Xil_Out32(DMA_S2MM_DMASR, DMA_SR_IOC_IRQ);
            Xil_DCacheInvalidateRange(CAPTURE_ADDR, CAPTURE_BYTES);
            return 0;
        }
    }

    xil_printf("DMA timeout, S2MM_DMASR = 0x%08lx\r\n",
               (unsigned long)Xil_In32(DMA_S2MM_DMASR));
    return -1;
}

int main(void)
{
    volatile uint32_t *buf = (volatile uint32_t *)CAPTURE_ADDR;
    Xil_Out32(GPIO2_TRI, 0x00000000U);
    Xil_Out32(GPIO2_DATA, 0x00000000U);

    xil_printf("\r\nZynq AXI DMA capture smoke test\r\n");
    xil_printf("DMA base     : 0x%08lx\r\n", (unsigned long)DMA_BASEADDR);
    xil_printf("Capture addr : 0x%08lx\r\n", (unsigned long)CAPTURE_ADDR);
    xil_printf("Capture bytes: %lu\r\n", (unsigned long)CAPTURE_BYTES);

    if (dma_capture_once() != 0) {
        xil_printf("DMA CAPTURE FAIL\r\n");
        while (1) {
            sleep(1);
        }
    }

    xil_printf("DMA CAPTURE PASS\r\n");
    xil_printf("First 16 words:\r\n");

    for (unsigned int i = 0; i < 16; i++) {
        uint32_t w = buf[i];
        uint16_t ramp = (uint16_t)(w & 0xFFFFU);
        uint16_t tri  = (uint16_t)(w >> 16);

        xil_printf("[%02u] raw=0x%08lx  tri=0x%04x  ramp=0x%04x\r\n",
                   i, (unsigned long)w, tri, ramp);
    }

    while (1) {
        sleep(1);
    }

    return 0;
}
