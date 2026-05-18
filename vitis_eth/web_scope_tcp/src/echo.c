/*
 * Copyright (C) 2009 - 2019 Xilinx, Inc.
 * All rights reserved.
 */

#include <stdio.h>
#include <stdint.h>
#include <string.h>

#include "lwip/err.h"
#include "lwip/tcp.h"

#include "xil_printf.h"
#include "xil_io.h"
#include "xil_cache.h"
#include "sleep.h"

#define TCP_CONN_PORT      6002U

#define DMA_BASEADDR       0x40400000U

#define DMA_S2MM_DMACR     (DMA_BASEADDR + 0x30U)
#define DMA_S2MM_DMASR     (DMA_BASEADDR + 0x34U)
#define DMA_S2MM_DA        (DMA_BASEADDR + 0x48U)
#define DMA_S2MM_LENGTH    (DMA_BASEADDR + 0x58U)

#define DMA_CR_RUNSTOP     0x00000001U
#define DMA_CR_RESET       0x00000004U

#define DMA_SR_IDLE        0x00000002U
#define DMA_SR_IOC_IRQ     0x00001000U
#define DMA_SR_ERR_MASK    0x00004070U

#define GPIO_BASEADDR      0x41200000U
#define GPIO2_DATA         (GPIO_BASEADDR + 0x08U)
#define GPIO2_TRI          (GPIO_BASEADDR + 0x0CU)

#define SOURCE_START       0x00000001U

#define CAPTURE_WORDS      1024U
#define CAPTURE_BYTES      (CAPTURE_WORDS * 4U)
#define CAPTURE_ADDR_A     0x01000000U
#define CAPTURE_ADDR_B     0x01010000U
#define TCP_CHUNK_BYTES    512U

struct stream_state {
    int active;
    int dma_busy;
    uint32_t dma_addr;
    uint32_t send_addr;
    uint32_t send_offset;
    uint32_t frame_count;
    uint32_t dma_wait_count;
};

static struct stream_state g_stream;

static void dma_reset(void)
{
    Xil_Out32(DMA_S2MM_DMACR, DMA_CR_RESET);
    while (Xil_In32(DMA_S2MM_DMACR) & DMA_CR_RESET) {
    }
}

static void source_start_pulse(void)
{
    Xil_Out32(GPIO2_DATA, SOURCE_START);
    usleep(10);
    Xil_Out32(GPIO2_DATA, 0x00000000U);
}

static int dma_start_capture(uint32_t dst_addr)
{
    uint32_t status;

    dma_reset();

    Xil_Out32(GPIO2_TRI, 0x00000000U);
    Xil_Out32(GPIO2_DATA, 0x00000000U);

    Xil_DCacheFlushRange(dst_addr, CAPTURE_BYTES);

    Xil_Out32(DMA_S2MM_DMACR, DMA_CR_RUNSTOP);
    Xil_Out32(DMA_S2MM_DA, dst_addr);
    Xil_Out32(DMA_S2MM_LENGTH, CAPTURE_BYTES);

    usleep(10);
    source_start_pulse();

    status = Xil_In32(DMA_S2MM_DMASR);
    if (status & DMA_SR_ERR_MASK) {
        xil_printf("DMA start error, S2MM_DMASR = 0x%08lx\r\n",
                   (unsigned long)status);
        return -1;
    }

    return 0;
}

static int dma_check_done(uint32_t dst_addr)
{
    uint32_t status = Xil_In32(DMA_S2MM_DMASR);

    if (status & DMA_SR_ERR_MASK) {
        xil_printf("DMA error, S2MM_DMASR = 0x%08lx\r\n",
                   (unsigned long)status);
        return -1;
    }

    if ((status & DMA_SR_IDLE) && (status & DMA_SR_IOC_IRQ)) {
        Xil_Out32(DMA_S2MM_DMASR, DMA_SR_IOC_IRQ);
        Xil_DCacheInvalidateRange(dst_addr, CAPTURE_BYTES);
        return 1;
    }

    return 0;
}

static int dma_capture_blocking(uint32_t dst_addr)
{
    uint32_t timeout = 10000000U;

    if (dma_start_capture(dst_addr) != 0) {
        return -1;
    }

    while (timeout--) {
        int done = dma_check_done(dst_addr);

        if (done != 0) {
            return (done > 0) ? 0 : -1;
        }
    }

    xil_printf("DMA timeout, S2MM_DMASR = 0x%08lx\r\n",
               (unsigned long)Xil_In32(DMA_S2MM_DMASR));
    return -1;
}

static err_t tcp_send_blocking(struct tcp_pcb *tpcb, const uint8_t *data, uint32_t len)
{
    uint32_t sent = 0;

    while (sent < len) {
        u16_t sndbuf = tcp_sndbuf(tpcb);
        u16_t chunk;
        err_t e;

        if (sndbuf == 0U) {
            tcp_output(tpcb);
            return ERR_MEM;
        }

        chunk = (len - sent > TCP_CHUNK_BYTES) ? TCP_CHUNK_BYTES : (u16_t)(len - sent);
        if (chunk > sndbuf) {
            chunk = sndbuf;
        }

        e = tcp_write(tpcb, data + sent, chunk, TCP_WRITE_FLAG_COPY);
        if (e != ERR_OK) {
            tcp_output(tpcb);
            return e;
        }

        sent += chunk;
    }

    tcp_output(tpcb);
    return ERR_OK;
}

static uint32_t other_capture_addr(uint32_t addr)
{
    return (addr == CAPTURE_ADDR_A) ? CAPTURE_ADDR_B : CAPTURE_ADDR_A;
}

static void stream_stop(void)
{
    g_stream.active = 0;
    g_stream.dma_busy = 0;
    g_stream.dma_addr = CAPTURE_ADDR_A;
    g_stream.send_addr = CAPTURE_ADDR_A;
    g_stream.send_offset = 0;
    g_stream.dma_wait_count = 0;
}

static int stream_start_background_dma(uint32_t dst_addr)
{
    if (dma_start_capture(dst_addr) != 0) {
        return -1;
    }

    g_stream.dma_busy = 1;
    g_stream.dma_addr = dst_addr;
    g_stream.dma_wait_count = 0;
    return 0;
}

static int stream_begin_pipeline(struct tcp_pcb *tpcb)
{
    (void)tpcb;

    stream_stop();
    g_stream.frame_count = 0;

    xil_printf("stream priming buffer A\r\n");
    if (dma_capture_blocking(CAPTURE_ADDR_A) != 0) {
        return -1;
    }

    g_stream.active = 1;
    g_stream.send_addr = CAPTURE_ADDR_A;
    g_stream.send_offset = 0;

    xil_printf("stream background DMA buffer B\r\n");
    if (stream_start_background_dma(CAPTURE_ADDR_B) != 0) {
        stream_stop();
        return -1;
    }

    return 0;
}

static err_t stream_pump(struct tcp_pcb *tpcb)
{
    while (g_stream.active) {
        u16_t sndbuf;
        u16_t chunk;
        err_t e;

        if (g_stream.send_offset < CAPTURE_BYTES) {
            const uint8_t *data;

            sndbuf = tcp_sndbuf(tpcb);
            if (sndbuf == 0U) {
                tcp_output(tpcb);
                return ERR_OK;
            }

            chunk = (CAPTURE_BYTES - g_stream.send_offset > TCP_CHUNK_BYTES) ?
                    TCP_CHUNK_BYTES : (u16_t)(CAPTURE_BYTES - g_stream.send_offset);
            if (chunk > sndbuf) {
                chunk = sndbuf;
            }

            data = (const uint8_t *)(g_stream.send_addr + g_stream.send_offset);
            e = tcp_write(tpcb, data, chunk, TCP_WRITE_FLAG_COPY);
            if (e == ERR_MEM) {
                tcp_output(tpcb);
                return ERR_OK;
            }
            if (e != ERR_OK) {
                xil_printf("stream tcp_write failed: %d\r\n", e);
                stream_stop();
                return ERR_OK;
            }

            g_stream.send_offset += chunk;
            continue;
        }

        /*
         * The just-sent frame has been copied into lwIP buffers, so its DDR
         * buffer can be reused for the next background DMA capture.
         */
        {
            uint32_t free_addr = g_stream.send_addr;
            int done;
            uint32_t wait_timeout = 10000000U;

            do {
                done = dma_check_done(g_stream.dma_addr);
                if (done != 0) {
                    break;
                }
                g_stream.dma_wait_count++;
            } while (--wait_timeout);

            if (done == 0) {
                const char fail_msg[] = "STRM_DMA_TIMEOUT";
                xil_printf("stream DMA wait timeout, S2MM_DMASR = 0x%08lx\r\n",
                           (unsigned long)Xil_In32(DMA_S2MM_DMASR));
                stream_stop();
                tcp_write(tpcb, fail_msg, sizeof(fail_msg) - 1, TCP_WRITE_FLAG_COPY);
                tcp_output(tpcb);
                return ERR_OK;
            }

            if (done < 0) {
                const char fail_msg[] = "STRM_DMA_FAIL";
                stream_stop();
                tcp_write(tpcb, fail_msg, sizeof(fail_msg) - 1, TCP_WRITE_FLAG_COPY);
                tcp_output(tpcb);
                return ERR_OK;
            }

            g_stream.frame_count++;
            if ((g_stream.frame_count & 0x3FU) == 0U) {
                xil_printf("streamed %lu frames, dma waits %lu\r\n",
                           (unsigned long)g_stream.frame_count,
                           (unsigned long)g_stream.dma_wait_count);
            }

            g_stream.send_addr = g_stream.dma_addr;
            g_stream.send_offset = 0;
            g_stream.dma_busy = 0;

            if (stream_start_background_dma(free_addr) != 0) {
                const char fail_msg[] = "STRM_DMA_START_FAIL";
                stream_stop();
                tcp_write(tpcb, fail_msg, sizeof(fail_msg) - 1, TCP_WRITE_FLAG_COPY);
                tcp_output(tpcb);
                return ERR_OK;
            }
        }
    }

    tcp_output(tpcb);
    return ERR_OK;
}

static err_t sent_callback(void *arg, struct tcp_pcb *tpcb, u16_t len)
{
    (void)arg;
    (void)len;
    return stream_pump(tpcb);
}

static err_t poll_callback(void *arg, struct tcp_pcb *tpcb)
{
    (void)arg;
    return stream_pump(tpcb);
}

int transfer_data(void)
{
    return 0;
}

void print_app_header(void)
{
    xil_printf("\n\r\n\r-----Zynq Web Scope TCP Server ------\n\r");
    xil_printf("CAP1: one frame, STRM: pipelined ping-pong stream on port 6002\r\n");
}

err_t recv_callback(void *arg, struct tcp_pcb *tpcb,
                    struct pbuf *p, err_t err)
{
    (void)arg;
    (void)err;

    if (!p) {
        stream_stop();
        tcp_close(tpcb);
        tcp_recv(tpcb, NULL);
        return ERR_OK;
    }

    tcp_recved(tpcb, p->len);

    if (p->len >= 4 && memcmp(p->payload, "CAP1", 4) == 0) {
        const uint8_t *capture_buf = (const uint8_t *)CAPTURE_ADDR_A;
        err_t wr_err;

        stream_stop();
        xil_printf("CAP1 command received\r\n");

        if (dma_capture_blocking(CAPTURE_ADDR_A) == 0) {
            xil_printf("DMA capture OK, sending %lu bytes\r\n",
                       (unsigned long)CAPTURE_BYTES);

            wr_err = tcp_send_blocking(tpcb, capture_buf, CAPTURE_BYTES);
            if (wr_err != ERR_OK) {
                xil_printf("tcp_send_blocking incomplete: %d\r\n", wr_err);
            }
        } else {
            const char fail_msg[] = "DMA_FAIL";
            tcp_write(tpcb, fail_msg, sizeof(fail_msg) - 1, TCP_WRITE_FLAG_COPY);
            tcp_output(tpcb);
        }
    } else if (p->len >= 4 && memcmp(p->payload, "STRM", 4) == 0) {
        xil_printf("STRM command received\r\n");

        if (stream_begin_pipeline(tpcb) == 0) {
            stream_pump(tpcb);
        } else {
            const char fail_msg[] = "STRM_START_FAIL";
            stream_stop();
            tcp_write(tpcb, fail_msg, sizeof(fail_msg) - 1, TCP_WRITE_FLAG_COPY);
            tcp_output(tpcb);
        }
    } else if (p->len >= 4 && memcmp(p->payload, "STOP", 4) == 0) {
        xil_printf("STOP command received\r\n");
        stream_stop();
    } else {
        const char msg[] = "Send CAP1 for one frame or STRM for pipelined stream\r\n";
        tcp_write(tpcb, msg, sizeof(msg) - 1, TCP_WRITE_FLAG_COPY);
        tcp_output(tpcb);
    }

    pbuf_free(p);
    return ERR_OK;
}

err_t accept_callback(void *arg, struct tcp_pcb *newpcb, err_t err)
{
    static int connection = 1;

    (void)arg;
    (void)err;

    stream_stop();
    g_stream.frame_count = 0;

    tcp_recv(newpcb, recv_callback);
    tcp_sent(newpcb, sent_callback);
    tcp_poll(newpcb, poll_callback, 2);
    tcp_arg(newpcb, (void *)(UINTPTR)connection);

    connection++;

    return ERR_OK;
}

int start_application(void)
{
    struct tcp_pcb *pcb;
    err_t err;
    unsigned port = TCP_CONN_PORT;

    pcb = tcp_new_ip_type(IPADDR_TYPE_ANY);
    if (!pcb) {
        xil_printf("Error creating PCB. Out of Memory\r\n");
        return -1;
    }

    err = tcp_bind(pcb, IP_ANY_TYPE, port);
    if (err != ERR_OK) {
        xil_printf("Unable to bind to port %d: err = %d\r\n", port, err);
        return -2;
    }

    tcp_arg(pcb, NULL);

    pcb = tcp_listen(pcb);
    if (!pcb) {
        xil_printf("Out of memory while tcp_listen\r\n");
        return -3;
    }

    tcp_accept(pcb, accept_callback);

    xil_printf("TCP capture server started @ port %d\r\n", port);

    return 0;
}
